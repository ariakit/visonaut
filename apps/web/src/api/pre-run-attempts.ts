import {
  createGitHubClient,
  numericId,
  SecurityError,
  type GitHubClient,
  type VerifiedRun,
  type VerifiedWebhook,
} from "@visonaut/security";
import { captureJobNames } from "@visonaut/protocol";
import { loadVerifiedMergeGroup, type ApiContext } from "./context.js";
import { object } from "./input.js";
import { completeWorkflowJobs } from "./jobs.js";
import { mergeBaseForHead } from "./merge.js";
import {
  completedHistoricalAttempt,
  mainWorkflowCandidate,
  workflowCandidate,
} from "./pre-run-candidates.js";
import {
  attemptCheck,
  completePreRunResult,
  ensureStoredCheck,
  externalId,
  preRunResult,
  recordPreRunCandidate,
  sameCandidate,
  sha,
  storeCandidateCheck,
  storedCheck,
  storedExternalId,
  type Candidate,
  type PreRunCheck,
} from "./pre-run-checks.js";
import { inheritVisualPlan } from "./pre-run-plan.js";
import { stagedAttemptRetentionMs } from "./workflow-retention.js";
import { afterRestoreSql } from "../operations/recovery.ts";

async function successfulSubmittedJobs(
  context: ApiContext,
  github: GitHubClient,
  run: Record<string, unknown>,
  row: PreRunCheck,
) {
  const configuration = context.configuration.workflowOwned;
  if (!configuration) return { submitted: false, successful: false };
  const submitted = await context.database
    .prepare(
      "SELECT submit_job_id FROM ingest_staged_runs WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=? AND tested_sha=? AND submitted_at IS NOT NULL",
    )
    .bind(github.repositoryId, numericId(run.id), run.run_attempt, row.tested_sha)
    .first<{ submit_job_id: string | null }>();
  if (!submitted) return { submitted: false, successful: false };
  const jobs = await completeWorkflowJobs(github, numericId(run.id));
  const captureNames = captureJobNames(configuration.captureJobName);
  const captureJobs = jobs.filter(
    (job) => typeof job.name === "string" && captureNames.shard(job.name) !== undefined,
  );
  const submitJobs = jobs.filter((job) => job.name === configuration.submitJobName);
  const visualJobs = [...captureJobs, ...submitJobs];
  return {
    submitted: true,
    successful:
      submitJobs.length === 1 &&
      String(submitJobs[0]?.id) === submitted.submit_job_id &&
      visualJobs.every((job) => job.status === "completed" && job.conclusion === "success"),
  };
}

async function retireBoundHistoricalCheck(
  context: ApiContext,
  github: GitHubClient,
  row: PreRunCheck,
  output: { title: string; summary: string },
) {
  if (!row.check_id) {
    throw new SecurityError("check_pending", 503, "The historical check is unavailable.");
  }
  const check = await preRunResult(context, row);
  if (check.status === "completed" && check.conclusion === "success") return true;
  const fenced = await context.database
    .prepare(`UPDATE pre_run_checks SET state='failed',updated_at=?
      WHERE external_id=? AND state='active' AND check_id=?
        AND NOT EXISTS (SELECT 1 FROM work_checks sender
          WHERE sender.id=pre_run_checks.check_id
            AND (sender.request_started=1 OR sender.ambiguous=1))
      RETURNING external_id`)
    .bind(Date.now(), row.external_id, row.check_id)
    .first();
  if (!fenced) {
    const current = await storedExternalId(context, row.external_id);
    const sending = await context.database
      .prepare(
        "SELECT 1 AS found FROM work_checks WHERE id=? AND (request_started=1 OR ambiguous=1)",
      )
      .bind(row.check_id)
      .first();
    if (current?.state !== "failed" || sending) {
      throw new SecurityError("check_pending", 503, "The prior check delivery is still pending.");
    }
  }
  const closed = await preRunResult(context, row);
  if (closed.status === "completed") return true;
  await completePreRunResult({ context, github, row, conclusion: "failure", output });
  const completed = await preRunResult(context, row);
  if (completed.status !== "completed" || completed.conclusion !== "failure") {
    throw new SecurityError("check_pending", 503, "The historical check did not close.");
  }
  return true;
}

interface FailAttemptCheckParams {
  context: ApiContext;
  github: GitHubClient;
  row: PreRunCheck;
  output: { title: string; summary: string };
}

/**
 * Fail the check of an attempt that has no run. The status comes before the
 * closed row, because no later pass sends the status of a closed row.
 */
async function failAttemptCheck({ context, github, row, output }: FailAttemptCheckParams) {
  await completePreRunResult({ context, github, row, conclusion: "failure", output });
  await context.database
    .prepare(
      "UPDATE pre_run_checks SET state='failed',updated_at=? WHERE external_id=? AND state='active' AND check_id=?",
    )
    .bind(Date.now(), row.external_id, row.check_id)
    .run();
}

/** Fail the check of a signed attempt that a later attempt replaced before its run existed. */
export async function failReplacedAttemptCheck(
  context: ApiContext,
  identity: { workflowRunId: string; workflowAttempt: number },
  summary: string,
) {
  const row = await attemptCheck(context, identity.workflowRunId, identity.workflowAttempt);
  if (row?.state !== "active") return;
  if (!row.check_id) return;
  const github = await createGitHubClient(context.configuration.github);
  await failAttemptCheck({
    context,
    github,
    row,
    // A status shows only its title, so the title names the next step.
    output: { title: "Visual capture did not complete. Rerun the failed jobs.", summary },
  });
}

async function historicalMainStageCanMaterialize(context: ApiContext, row: PreRunCheck) {
  const configuration = context.configuration.workflowOwned;
  if (!configuration || !row.workflow_run_id || row.workflow_attempt === null) return false;
  // Match the durable reconciler's retention and workflow admission
  // before acknowledging a receipt that leaves its App check pending.
  const staged = await context.database
    .prepare(
      `SELECT 1 AS found FROM ingest_staged_runs staged
      LEFT JOIN visonaut_runs materialized ON materialized.id=staged.id
      WHERE staged.repository_id=? AND staged.workflow_run_id=?
        AND staged.workflow_attempt=? AND staged.tested_sha=?
        AND staged.retention_state='live' AND staged.submitted_at IS NOT NULL
        AND staged.created_at>? AND staged.submit_job_id IS NOT NULL
        AND staged.submit_verified_json IS NOT NULL
        AND staged.caller_workflow_path=? AND staged.capture_job_prefix=?
        AND staged.submit_job_name=?
        AND (materialized.id IS NULL OR (materialized.active=1
          AND materialized.sealed_at IS NULL AND materialized.state='uploading'))
        AND NOT EXISTS (SELECT 1 FROM visonaut_runs newer
          WHERE newer.project_id=? AND newer.external_run_id=staged.workflow_run_id
            AND newer.attempt>staged.workflow_attempt AND newer.sealed_at IS NOT NULL)
      LIMIT 1`,
    )
    .bind(
      row.repository_id,
      row.workflow_run_id,
      row.workflow_attempt,
      row.tested_sha,
      Date.now() - stagedAttemptRetentionMs,
      configuration.callerWorkflowPath,
      configuration.captureJobName,
      configuration.submitJobName,
      context.configuration.projectId,
    )
    .first();
  return Boolean(staged);
}

interface HistoricalWorkflowParams {
  context: ApiContext;
  github: GitHubClient;
  run: Record<string, unknown>;
  action: string;
}

async function retireSupersededMainAttempt({
  context,
  github,
  run,
  action,
}: HistoricalWorkflowParams) {
  if (run.event !== "push" || run.status !== "completed" || run.head_branch !== "main") {
    return false;
  }
  const runId = numericId(run.id);
  const attempt = run.run_attempt;
  if (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    return false;
  }
  const testedSha = sha(run.head_sha);
  const row = await attemptCheck(context, runId, attempt);
  if (
    !testedSha ||
    !row ||
    row.repository_id !== github.repositoryId ||
    row.kind !== "main" ||
    row.ref !== "refs/heads/main" ||
    row.source_sha !== testedSha ||
    row.tested_sha !== testedSha ||
    row.pull_request_number !== null ||
    !row.check_id
  ) {
    return false;
  }
  const ref = object(await github.request(`/repos/${github.repository}/git/ref/heads/main`));
  const currentSha = sha(object(ref.object).sha);
  if (!currentSha || currentSha === testedSha) return false;
  const check = await preRunResult(context, row);
  // A delayed progress delivery may arrive after the live run completes.
  if (action !== "completed") return true;
  if (check.status !== "completed" && row.state === "active") {
    const sealed = await context.database
      .prepare(
        "SELECT 1 AS found FROM visonaut_runs WHERE project_id=? AND external_run_id=? AND attempt=? AND tested_sha=? AND active=1 AND sealed_at IS NOT NULL AND state!='failed' LIMIT 1",
      )
      .bind(context.configuration.projectId, runId, attempt, testedSha)
      .first();
    if (sealed) return true;
    const submitted = await successfulSubmittedJobs(context, github, run, row);
    // A successful signed Submit can still materialize after the workflow ends.
    if (submitted.successful && (await historicalMainStageCanMaterialize(context, row))) {
      return true;
    }
  }
  return retireBoundHistoricalCheck(context, github, row, {
    title: "Visual capture was superseded",
    summary: "Main advanced before this workflow attempt completed.",
  });
}

/**
 * A pull request with a moved head or target never makes this attempt current
 * again. Its progress has no work once its check is complete (failed by the
 * completed delivery, or passed by a Plan with no visual work) and no signed
 * work owns the attempt.
 */
async function settledPullRequestAttempt(
  context: ApiContext,
  github: GitHubClient,
  row: PreRunCheck,
) {
  const settled = await context.database
    .prepare(`SELECT 1 AS found FROM pre_run_checks bound
      WHERE bound.external_id=? AND bound.workflow_run_id=? AND bound.workflow_attempt=?
        AND bound.lease_until IS NULL
        AND NOT EXISTS(SELECT 1 FROM ingest_staged_runs
          WHERE repository_id=? AND workflow_run_id=bound.workflow_run_id
            AND workflow_attempt=bound.workflow_attempt)
        AND NOT EXISTS(SELECT 1 FROM visonaut_runs
          WHERE project_id=? AND external_run_id=bound.workflow_run_id
            AND attempt=bound.workflow_attempt)`)
    .bind(
      row.external_id,
      row.workflow_run_id,
      row.workflow_attempt,
      github.repositoryId,
      context.configuration.projectId,
    )
    .first();
  return settled !== null;
}

async function retireSupersededPullRequestAttempt({
  context,
  github,
  run,
  action,
}: HistoricalWorkflowParams) {
  if (run.event !== "pull_request") return false;
  const runId = numericId(run.id);
  const attempt = run.run_attempt;
  if (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    return false;
  }
  const row = await attemptCheck(context, runId, attempt);
  if (
    !row ||
    row.repository_id !== github.repositoryId ||
    row.kind !== "pull_request" ||
    row.source_sha !== run.head_sha ||
    row.pull_request_number === null ||
    row.ref !== `refs/pull/${row.pull_request_number}/merge` ||
    !Array.isArray(run.pull_requests) ||
    (run.pull_requests.length !== 0 &&
      !run.pull_requests.some((value) => object(value).number === row.pull_request_number))
  ) {
    return false;
  }
  const root = `/repos/${github.repository}`;
  const pull = object(await github.request(`${root}/pulls/${row.pull_request_number}`));
  const head = object(pull.head);
  const base = object(pull.base);
  if (
    numericId(object(head.repo).id) !== github.repositoryId ||
    numericId(object(base.repo).id) !== github.repositoryId
  ) {
    throw new SecurityError("workflow_identity", 503, "The pull-request repository changed.");
  }
  // GitHub drops a closed PR from workflow_run.pull_requests, but the bound
  // attempt and its verified App check still identify the original PR.
  if (run.pull_requests.length === 0 && pull.state !== "closed") return false;
  if (action !== "completed") {
    if (!row.check_id) return false;
    const closed = run.pull_requests.length === 0 && pull.state === "closed";
    const moved =
      pull.state === "open" &&
      run.status === "completed" &&
      (base.ref !== "main" || head.ref !== run.head_branch || head.sha !== row.source_sha);
    if (!closed && !moved) return false;
    const check = await preRunResult(context, row);
    // Only a completed delivery may close the check, even when the live run
    // has finished since this progress delivery was sent.
    if (closed) return true;
    if (check.status !== "completed") return false;
    return settledPullRequestAttempt(context, github, row);
  }
  if (run.status !== "completed") return false;
  // A temporary merge-ref mismatch stays retryable while GitHub updates it.
  if (
    pull.state === "open" &&
    base.ref === "main" &&
    head.ref === run.head_branch &&
    head.sha === row.source_sha
  ) {
    const currentMergeSha = sha(pull.merge_commit_sha);
    if (!currentMergeSha) return false;
    const mergeRef = object(
      await github.request(`${root}/git/ref/pull/${row.pull_request_number}/merge`),
    );
    if (object(mergeRef.object).sha !== currentMergeSha) return false;
    if (
      (await mergeBaseForHead(github, currentMergeSha, row.source_sha)) &&
      (await mergeBaseForHead(github, row.tested_sha, row.source_sha)) === row.base_sha
    ) {
      return false;
    }
  }
  return retireBoundHistoricalCheck(context, github, row, {
    title: "Visual capture was superseded",
    summary: "The pull request head or target changed before capture completed.",
  });
}

async function retireUnboundTerminalPullRequestAttempt(
  context: ApiContext,
  github: GitHubClient,
  run: Record<string, unknown>,
) {
  if (run.event !== "pull_request" || run.status !== "completed") return false;
  const sourceSha = sha(run.head_sha);
  if (!sourceSha) return false;
  const runId = numericId(run.id);
  const attempt = run.run_attempt;
  if (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    return false;
  }
  if (await attemptCheck(context, runId, attempt)) return false;
  const previous = await context.database
    .prepare(
      `SELECT * FROM pre_run_checks WHERE workflow_run_id=? AND workflow_attempt<? AND ${afterRestoreSql("pre_run_checks.created_at")} ORDER BY workflow_attempt DESC`,
    )
    .bind(runId, attempt)
    .all<PreRunCheck>();
  const bound = previous.results.find((row) => row.check_id);
  if (
    !bound &&
    previous.results.length === 0 &&
    Array.isArray(run.pull_requests) &&
    run.pull_requests.length <= 1
  ) {
    // A terminal notification has no work to settle when neither signed
    // ingest nor a legacy check owns the attempt or its PR source head.
    const ownerQuery = context.database
      .prepare(`SELECT 1 AS found WHERE
        EXISTS(SELECT 1 FROM pre_run_checks WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
        OR EXISTS(SELECT 1 FROM pre_run_checks WHERE kind='pull_request' AND source_sha=? AND repository_id=?)
        OR EXISTS(SELECT 1 FROM ingest_staged_runs
          WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
        OR EXISTS(SELECT 1 FROM visonaut_runs WHERE project_id=? AND external_run_id=? AND attempt=?)`)
      .bind(
        github.repositoryId,
        runId,
        attempt,
        sourceSha,
        github.repositoryId,
        github.repositoryId,
        runId,
        attempt,
        context.configuration.projectId,
        runId,
        attempt,
      );
    if (await ownerQuery.first()) return false;
    if (run.pull_requests.length === 0) return true;
    const association = object(run.pull_requests[0]);
    const number = association.number;
    if (
      typeof number !== "number" ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      numericId(object(object(association.head).repo).id) !== github.repositoryId ||
      numericId(object(object(association.base).repo).id) !== github.repositoryId
    ) {
      return false;
    }
    const pull = object(await github.request(`/repos/${github.repository}/pulls/${number}`));
    const head = object(pull.head);
    const base = object(pull.base);
    const currentSourceSha = sha(head.sha);
    const baseRef = base.ref;
    if (
      !currentSourceSha ||
      typeof baseRef !== "string" ||
      !baseRef ||
      /\s/u.test(baseRef) ||
      numericId(object(head.repo).id) !== github.repositoryId ||
      numericId(object(base.repo).id) !== github.repositoryId
    ) {
      return false;
    }
    if (pull.state !== "closed") {
      if (pull.state !== "open") return false;
      // GitHub retains associations for replaced heads and non-main targets.
      if (currentSourceSha === sourceSha && baseRef === "main") return false;
    }
    // Signed work can acquire ownership while the current PR is read.
    return (await ownerQuery.first()) === null;
  }
  const checkId = bound?.check_id;
  const number = bound?.pull_request_number;
  if (
    !bound ||
    !checkId ||
    !number ||
    bound.repository_id !== github.repositoryId ||
    bound.kind !== "pull_request" ||
    bound.source_sha !== run.head_sha ||
    bound.ref !== `refs/pull/${number}/merge` ||
    previous.results.some(
      (row) =>
        row.repository_id !== bound.repository_id ||
        row.kind !== bound.kind ||
        row.source_sha !== bound.source_sha ||
        row.pull_request_number !== number ||
        row.ref !== bound.ref,
    ) ||
    !Array.isArray(run.pull_requests) ||
    (run.pull_requests.length !== 0 &&
      (run.pull_requests.length !== 1 || object(run.pull_requests[0]).number !== number))
  ) {
    return false;
  }
  await preRunResult(context, bound);
  const pull = object(await github.request(`/repos/${github.repository}/pulls/${number}`));
  const head = object(pull.head);
  const base = object(pull.base);
  if (
    numericId(object(head.repo).id) !== github.repositoryId ||
    numericId(object(base.repo).id) !== github.repositoryId
  ) {
    return false;
  }
  if (pull.state === "closed") return true;
  if (pull.state !== "open") return false;
  if (base.ref !== "main" || head.ref !== run.head_branch || head.sha !== bound.source_sha) {
    return true;
  }
  const currentMergeSha = sha(pull.merge_commit_sha);
  if (!currentMergeSha) return false;
  const mergeRef = object(
    await github.request(`/repos/${github.repository}/git/ref/pull/${number}/merge`),
  );
  if (object(mergeRef.object).sha !== currentMergeSha) return false;
  return (
    !(await mergeBaseForHead(github, currentMergeSha, bound.source_sha)) ||
    (await mergeBaseForHead(github, bound.tested_sha, bound.source_sha)) !== bound.base_sha
  );
}

/** A recorded candidate that has no check, no claim, no binding, and no Plan. */
function isUncreatedCandidate(row: PreRunCheck) {
  return (
    row.state === "pending" &&
    row.check_id === null &&
    row.request_started === 0 &&
    row.lease_until === null &&
    row.workflow_run_id === null &&
    row.workflow_attempt === null &&
    row.plan_visual_required === null &&
    row.plan_reported_at === null &&
    row.plan_job_id === null
  );
}

async function uncreatedGonePullRequestAttemptIsHistorical(
  context: ApiContext,
  github: GitHubClient,
  run: Record<string, unknown>,
) {
  if (run.event !== "pull_request" || run.status !== "completed") return false;
  const sourceSha = sha(run.head_sha);
  const attempt = run.run_attempt;
  if (!sourceSha || typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    return false;
  }
  if (!Array.isArray(run.pull_requests) || run.pull_requests.length > 1) return false;
  // An edited PR after main moved records another merge of the same head, so
  // each candidate of the head must be passive and belong to one PR.
  const rows = await context.database
    .prepare(
      `SELECT * FROM pre_run_checks WHERE repository_id=? AND kind='pull_request'
        AND source_sha=? AND ${afterRestoreSql("pre_run_checks.created_at")}`,
    )
    .bind(github.repositoryId, sourceSha)
    .all<PreRunCheck>();
  const number = rows.results[0]?.pull_request_number;
  if (!number || !Number.isSafeInteger(number) || number < 1) return false;
  const ref = `refs/pull/${number}/merge`;
  for (const row of rows.results) {
    if (row.pull_request_number !== number) return false;
    if (row.ref !== ref) return false;
    if (!isUncreatedCandidate(row)) return false;
  }
  if (run.pull_requests.length === 1) {
    const association = object(run.pull_requests[0]);
    if (
      association.number !== number ||
      numericId(object(object(association.head).repo).id) !== github.repositoryId ||
      numericId(object(object(association.base).repo).id) !== github.repositoryId
    ) {
      return false;
    }
  }
  const pull = object(await github.request(`/repos/${github.repository}/pulls/${number}`));
  const head = object(pull.head);
  const base = object(pull.base);
  const currentSourceSha = sha(head.sha);
  if (
    !currentSourceSha ||
    numericId(object(head.repo).id) !== github.repositoryId ||
    numericId(object(base.repo).id) !== github.repositoryId
  ) {
    return false;
  }
  // A new push cancels the older run before its Plan reports. A pull request
  // that is closed, or that has another head or target, never makes this
  // candidate current again.
  if (pull.state !== "closed") {
    if (pull.state !== "open") return false;
    if (currentSourceSha === sourceSha && base.ref === "main") return false;
  }
  const runId = numericId(run.id);
  // Retain passive provenance so a reopened PR can still create its check.
  const historical = await context.database
    .prepare(`SELECT 1 AS found WHERE
      EXISTS(SELECT 1 FROM pre_run_checks WHERE repository_id=? AND kind='pull_request'
        AND source_sha=? AND ${afterRestoreSql("pre_run_checks.created_at")})
      AND NOT EXISTS(SELECT 1 FROM pre_run_checks candidate
        WHERE candidate.repository_id=? AND candidate.kind='pull_request' AND candidate.source_sha=?
          AND (candidate.pull_request_number!=? OR candidate.ref!=? OR candidate.state!='pending'
            OR candidate.check_id IS NOT NULL OR candidate.request_started!=0
            OR candidate.lease_until IS NOT NULL OR candidate.workflow_run_id IS NOT NULL
            OR candidate.workflow_attempt IS NOT NULL OR candidate.plan_visual_required IS NOT NULL
            OR candidate.plan_reported_at IS NOT NULL OR candidate.plan_job_id IS NOT NULL))
      AND NOT EXISTS(SELECT 1 FROM pre_run_checks WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
      AND NOT EXISTS(SELECT 1 FROM ingest_staged_runs WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
      AND NOT EXISTS(SELECT 1 FROM visonaut_runs WHERE project_id=? AND external_run_id=? AND attempt=?)`)
    .bind(
      github.repositoryId,
      sourceSha,
      github.repositoryId,
      sourceSha,
      number,
      ref,
      github.repositoryId,
      runId,
      attempt,
      github.repositoryId,
      runId,
      attempt,
      context.configuration.projectId,
      runId,
      attempt,
    )
    .first();
  return historical !== null;
}

async function ownsWorkflowAttempt(
  context: ApiContext,
  github: GitHubClient,
  runId: string,
  attempt: number,
) {
  const owned = await context.database
    .prepare(`SELECT 1 AS found WHERE
      EXISTS(SELECT 1 FROM pre_run_checks WHERE repository_id=? AND workflow_run_id=?)
      OR EXISTS(SELECT 1 FROM ingest_staged_runs WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
      OR EXISTS(SELECT 1 FROM visonaut_runs WHERE project_id=? AND external_run_id=? AND attempt=?)`)
    .bind(
      github.repositoryId,
      runId,
      github.repositoryId,
      runId,
      attempt,
      context.configuration.projectId,
      runId,
      attempt,
    )
    .first();
  return owned !== null;
}

interface UnboundCheckedCandidatesParams {
  context: ApiContext;
  github: GitHubClient;
  sourceSha: string;
  runId: string;
}

/**
 * The candidates of a pull request head that have a created check and no
 * workflow attempt. The list can be empty: a check of another run, and a
 * candidate with no check, leave nothing to close for this run. The result is
 * null when a candidate can still get work, or belongs to another pull request.
 * GitHub lists the current pull request of a branch in `pull_requests`, so the
 * rows, not the run, name the pull request.
 */
async function unboundCheckedCandidates({
  context,
  github,
  sourceSha,
  runId,
}: UnboundCheckedCandidatesParams) {
  const rows = await context.database
    .prepare(
      `SELECT * FROM pre_run_checks WHERE repository_id=? AND kind='pull_request'
        AND source_sha=? AND ${afterRestoreSql("pre_run_checks.created_at")}`,
    )
    .bind(github.repositoryId, sourceSha)
    .all<PreRunCheck>();
  const number = rows.results[0]?.pull_request_number;
  if (!number) return null;
  const candidates: Array<PreRunCheck & { check_id: string }> = [];
  for (const row of rows.results) {
    if (row.pull_request_number !== number) return null;
    if (row.ref !== `refs/pull/${number}/merge`) return null;
    // The deliveries of the other run settle its own check.
    if (row.workflow_run_id !== null && row.workflow_run_id !== runId) continue;
    if (isUncreatedCandidate(row)) continue;
    const checkId = row.check_id;
    if (!checkId) return null;
    if (row.workflow_run_id !== null || row.workflow_attempt !== null) return null;
    if (row.lease_until !== null) return null;
    if (!["active", "failed"].includes(row.state)) return null;
    candidates.push({ ...row, check_id: checkId });
  }
  return { number, candidates };
}

/**
 * A push to a pull request can leave an active row that no workflow attempt
 * bound, with its status in progress. When the pull request is closed, or has
 * another head or target, the completed delivery fails the status, and each
 * delivery of the run ends. A run that ended before it bound a check also ends
 * here when another run owns the check of the same head.
 */
async function retireStaleUnboundPullRequestCheck({
  context,
  github,
  run,
  action,
}: HistoricalWorkflowParams) {
  if (run.event !== "pull_request") return false;
  if (run.status !== "completed") return false;
  const sourceSha = sha(run.head_sha);
  const attempt = run.run_attempt;
  if (!sourceSha) return false;
  if (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    return false;
  }
  const runId = numericId(run.id);
  if (await ownsWorkflowAttempt(context, github, runId, attempt)) return false;
  const readCandidates = () => unboundCheckedCandidates({ context, github, sourceSha, runId });
  const recorded = await readCandidates();
  if (!recorded) return false;
  const pull = object(await github.request(`/repos/${github.repository}/pulls/${recorded.number}`));
  const head = object(pull.head);
  const base = object(pull.base);
  if (
    numericId(object(head.repo).id) !== github.repositoryId ||
    numericId(object(base.repo).id) !== github.repositoryId
  ) {
    return false;
  }
  if (pull.state !== "closed") {
    if (pull.state !== "open") return false;
    if (head.sha === sourceSha && base.ref === "main") return false;
  }
  // Signed work can acquire ownership while the pull request is read, and a
  // candidate can get a check.
  if (await ownsWorkflowAttempt(context, github, runId, attempt)) return false;
  const stale = await readCandidates();
  if (stale?.number !== recorded.number) return false;
  for (const row of stale.candidates) {
    const check = await preRunResult(context, row);
    if (action !== "completed") {
      // Only the completed delivery may close the check.
      if (check.status !== "completed") return false;
      continue;
    }
    // A passed result keeps its row, like in `retireBoundHistoricalCheck`.
    if (check.status === "completed" && check.conclusion === "success") continue;
    // The fence of `retireBoundHistoricalCheck` takes only an `active` row, and
    // it does not require the row to stay unbound.
    const fenced = await context.database
      .prepare(`UPDATE pre_run_checks SET state='failed',updated_at=?
        WHERE external_id=? AND state='active' AND check_id=?
          AND lease_until IS NULL AND workflow_run_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM work_checks sender
            WHERE sender.id=pre_run_checks.check_id
              AND (sender.request_started=1 OR sender.ambiguous=1))
        RETURNING external_id`)
      .bind(Date.now(), row.external_id, row.check_id)
      .first();
    if (!fenced && (await storedExternalId(context, row.external_id))?.state !== "failed") {
      return false;
    }
    await retireBoundHistoricalCheck(context, github, row, {
      title: "Visual capture was superseded",
      summary: "The pull request head or target changed before capture started.",
    });
  }
  return true;
}

/**
 * A new push to main cancels the older run before its Plan reports, so no App
 * check is bound to it. When main moved, no delivery of that run has work.
 */
async function uncreatedSupersededMainAttemptIsHistorical(
  context: ApiContext,
  github: GitHubClient,
  run: Record<string, unknown>,
) {
  if (run.event !== "push" || run.status !== "completed" || run.head_branch !== "main") {
    return false;
  }
  const testedSha = sha(run.head_sha);
  const attempt = run.run_attempt;
  if (!testedSha || typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    return false;
  }
  const ref = object(await github.request(`/repos/${github.repository}/git/ref/heads/main`));
  const currentSha = sha(object(ref.object).sha);
  if (!currentSha || currentSha === testedSha) return false;
  const runId = numericId(run.id);
  // A main candidate with a check, a lease, or a binding keeps its delivery,
  // and so does any signed work of this attempt. A candidate bound to another
  // attempt of this run belongs to that attempt: a rerun that did not bind
  // never settles it.
  const historical = await context.database
    .prepare(`SELECT 1 AS found WHERE
      NOT EXISTS(SELECT 1 FROM pre_run_checks WHERE tested_sha=? AND kind='main'
        AND (state!='pending' OR check_id IS NOT NULL OR request_started!=0
          OR lease_until IS NOT NULL OR workflow_run_id IS NOT NULL)
        AND NOT (workflow_run_id IS ? AND workflow_attempt IS NOT ?))
      AND NOT EXISTS(SELECT 1 FROM pre_run_checks WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
      AND NOT EXISTS(SELECT 1 FROM ingest_staged_runs WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt=?)
      AND NOT EXISTS(SELECT 1 FROM visonaut_runs WHERE project_id=? AND external_run_id=? AND attempt=?)`)
    .bind(
      testedSha,
      runId,
      attempt,
      github.repositoryId,
      runId,
      attempt,
      github.repositoryId,
      runId,
      attempt,
      context.configuration.projectId,
      runId,
      attempt,
    )
    .first();
  return historical !== null;
}

async function bindWorkflowCheck(
  context: ApiContext,
  github: GitHubClient,
  run: Record<string, unknown>,
  candidate: PreRunCheck,
) {
  const runId = numericId(run.id);
  const attempt = run.run_attempt;
  if (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt < 1) {
    throw new SecurityError("workflow_identity", 503, "The workflow attempt is unavailable.");
  }
  const existing = await attemptCheck(context, runId, attempt);
  if (existing) {
    if (
      existing.repository_id !== github.repositoryId ||
      existing.tested_sha !== candidate.tested_sha ||
      !sameCandidate(existing, {
        testedSha: candidate.tested_sha,
        sourceSha: candidate.source_sha,
        baseSha: candidate.base_sha,
        kind: candidate.kind,
        ref: candidate.ref,
        pullRequestNumber: candidate.pull_request_number,
        docsOnly: Boolean(candidate.docs_only),
      })
    ) {
      throw new SecurityError("workflow_conflict", 409, "The workflow attempt changed candidate.");
    }
    await ensureStoredCheck(context, github, existing, async () => {
      const current = await workflowCandidate({ context, github, run });
      return current?.tested_sha === existing.tested_sha;
    });
    return (await attemptCheck(context, runId, attempt)) ?? existing;
  }
  if (candidate.state === "active" && candidate.workflow_run_id === null) {
    if (!candidate.check_id) {
      throw new SecurityError("check_pending", 503, "The candidate check is unavailable.");
    }
    const check = await preRunResult(context, candidate);
    if (check.status !== "completed") {
      await context.database
        .prepare(
          "UPDATE pre_run_checks SET workflow_run_id=?,workflow_attempt=?,updated_at=? WHERE external_id=? AND state='active' AND workflow_run_id IS NULL",
        )
        .bind(runId, attempt, Date.now(), candidate.external_id)
        .run();
      const bound = await attemptCheck(context, runId, attempt);
      if (bound) return bound;
    }
  }
  if (candidate.state === "pending" || candidate.state === "creating") {
    throw new SecurityError("check_pending", 503, "The first candidate check is not ready.");
  }
  if (!candidate.check_id) {
    throw new SecurityError("pre_run_check", 503, "The previous candidate check is unavailable.");
  }
  const previous = await preRunResult(context, candidate);
  if (previous.status !== "completed") {
    if (
      candidate.workflow_run_id !== runId ||
      candidate.workflow_attempt === null ||
      candidate.workflow_attempt >= attempt
    ) {
      throw new SecurityError(
        "check_pending",
        503,
        "The previous workflow check is still pending.",
      );
    }
    await completedHistoricalAttempt(github, run, candidate.workflow_attempt);
  }
  // A sender that already passed its current-check guard remains visible as
  // request_started until its remote POST finishes. Do not race that send.
  await context.database
    .prepare(
      "UPDATE pre_run_checks SET state='failed',updated_at=? WHERE external_id=? AND state='active'",
    )
    .bind(Date.now(), candidate.external_id)
    .run();
  const sending = await context.database
    .prepare("SELECT 1 AS found FROM work_checks WHERE id=? AND (request_started=1 OR ambiguous=1)")
    .bind(candidate.check_id)
    .first();
  if (sending) {
    throw new SecurityError("check_pending", 503, "The prior check delivery is still pending.");
  }
  const settled = await preRunResult(context, candidate);
  if (settled.status !== "completed") {
    await completePreRunResult({
      context,
      github,
      row: candidate,
      conclusion: "failure",
      output: {
        title: "Visual capture was superseded",
        summary: `A verified rerun started as workflow attempt ${attempt}.`,
      },
    });
    const closed = await preRunResult(context, candidate);
    if (closed.status !== "completed" || closed.conclusion !== "failure") {
      throw new SecurityError("check_pending", 503, "The previous workflow check did not close.");
    }
  }
  const nextGeneration = candidate.generation + 1;
  const now = Date.now();
  await context.database
    .prepare(
      "INSERT INTO pre_run_checks(tested_sha,generation,repository_id,source_sha,base_sha,kind,ref,pull_request_number,docs_only,external_id,check_head_sha,workflow_run_id,workflow_attempt,created_at,updated_at) SELECT tested_sha,generation+1,repository_id,source_sha,base_sha,kind,ref,pull_request_number,0,?,check_head_sha,?,?,?,? FROM pre_run_checks WHERE external_id=? ON CONFLICT DO NOTHING",
    )
    .bind(
      externalId(candidate.tested_sha, nextGeneration),
      runId,
      attempt,
      now,
      now,
      candidate.external_id,
    )
    .run();
  const next = await attemptCheck(context, runId, attempt);
  if (!next || next.generation !== nextGeneration) {
    throw new SecurityError("workflow_conflict", 503, "The next attempt check is not ready.");
  }
  await ensureStoredCheck(context, github, next, async () => {
    const current = await workflowCandidate({ context, github, run });
    return current?.external_id === next.external_id;
  });
  return (await attemptCheck(context, runId, attempt)) ?? next;
}

/** Bind the pending check before a signed Submit reads capture artifacts. */
export async function ensureSignedAttemptCheck(
  context: ApiContext,
  github: GitHubClient,
  identity: Pick<
    VerifiedRun,
    | "workflowRunId"
    | "workflowAttempt"
    | "testedSha"
    | "sourceHead"
    | "targetHead"
    | "event"
    | "ref"
    | "pullRequestNumber"
  >,
) {
  const configuration = context.configuration.workflowOwned;
  if (!configuration) {
    throw new SecurityError("workflow_configuration", 503, "The trusted workflow is unavailable.");
  }
  const run = object(
    await github.request(`/repos/${github.repository}/actions/runs/${identity.workflowRunId}`),
  );
  if (
    numericId(run.id) !== identity.workflowRunId ||
    run.run_attempt !== identity.workflowAttempt ||
    run.head_sha !== identity.sourceHead ||
    run.event !== identity.event ||
    run.path !== configuration.callerWorkflowPath ||
    numericId(object(run.repository).id) !== github.repositoryId
  ) {
    throw new SecurityError("workflow_identity", 503, "The signed workflow attempt changed.");
  }
  const reported = await context.database
    .prepare(`SELECT *,${afterRestoreSql("pre_run_checks.created_at")} AS current_epoch
    FROM pre_run_checks WHERE workflow_run_id=? AND workflow_attempt=?`)
    .bind(identity.workflowRunId, identity.workflowAttempt)
    .first<PreRunCheck & { current_epoch: number }>();
  // Restored attempt identities stay fixed, even when a new token is issued.
  if (reported && !reported.current_epoch) {
    throw new SecurityError(
      "restored_attempt",
      409,
      "The workflow attempt predates recovery. Start a new attempt.",
    );
  }
  if (reported?.plan_visual_required === 0)
    throw new SecurityError(
      "visual_not_required",
      409,
      "The trusted Plan selected no visual capture.",
    );
  if (
    identity.event === "pull_request" &&
    identity.pullRequestNumber &&
    !(await storedCheck(context, identity.testedSha))
  ) {
    const signedCandidate: Candidate = {
      testedSha: identity.testedSha,
      sourceSha: identity.sourceHead,
      baseSha: identity.targetHead,
      kind: "pull_request",
      ref: identity.ref,
      pullRequestNumber: identity.pullRequestNumber,
      docsOnly: false,
    };
    await storeCandidateCheck({
      context,
      github,
      candidate: signedCandidate,
      currentCandidate: async () => {
        const current = await workflowCandidate({
          context,
          github,
          run,
          testedSha: identity.testedSha,
        });
        return current && sameCandidate(current, signedCandidate) ? signedCandidate : null;
      },
      validateBeforeCreation: true,
      createCheck: true,
    });
  }
  if (
    (identity.event === "push" || identity.event === "workflow_dispatch") &&
    (await storedCheck(context, identity.testedSha))?.kind !== "main"
  ) {
    const signedCandidate = await mainWorkflowCandidate(
      context,
      github,
      identity.workflowRunId,
      identity.workflowAttempt,
    );
    if (!signedCandidate || signedCandidate.testedSha !== identity.testedSha) {
      throw new SecurityError(
        "workflow_candidate",
        503,
        "The signed main candidate is unavailable.",
      );
    }
    await storeCandidateCheck({
      context,
      github,
      candidate: signedCandidate,
      currentCandidate: async () => {
        const current = await workflowCandidate({ context, github, run });
        return current && sameCandidate(current, signedCandidate) ? signedCandidate : null;
      },
      validateBeforeCreation: true,
      createCheck: true,
    });
  }
  if (identity.event === "merge_group" && !(await storedCheck(context, identity.testedSha))) {
    const group = await loadVerifiedMergeGroup(context, identity.testedSha);
    if (
      !group ||
      group.repositoryId !== github.repositoryId ||
      group.headSha !== identity.testedSha ||
      group.headRef !== identity.ref ||
      group.baseRef !== "refs/heads/main" ||
      group.baseSha !== identity.targetHead ||
      identity.sourceHead !== identity.testedSha ||
      !identity.ref.startsWith("refs/heads/gh-readonly-queue/main/")
    ) {
      throw new SecurityError("workflow_candidate", 503, "The verified merge group changed.");
    }
    const signedCandidate: Candidate = {
      testedSha: identity.testedSha,
      sourceSha: identity.sourceHead,
      baseSha: identity.targetHead,
      kind: "merge_group",
      ref: identity.ref,
      pullRequestNumber: null,
      docsOnly: false,
    };
    await storeCandidateCheck({
      context,
      github,
      candidate: signedCandidate,
      currentCandidate: async () => {
        const current = await workflowCandidate({ context, github, run });
        return current && sameCandidate(current, signedCandidate) ? signedCandidate : null;
      },
      validateBeforeCreation: true,
      createCheck: true,
    });
  }
  const candidate = await workflowCandidate({
    context,
    github,
    run,
    testedSha: identity.testedSha,
  });
  if (!candidate || candidate.tested_sha !== identity.testedSha || candidate.docs_only) {
    throw new SecurityError("workflow_candidate", 503, "The signed candidate is unavailable.");
  }
  if (
    identity.event === "pull_request" &&
    (candidate.kind !== "pull_request" ||
      candidate.pull_request_number !== identity.pullRequestNumber ||
      candidate.ref !== identity.ref ||
      candidate.base_sha !== identity.targetHead ||
      candidate.source_sha !== identity.sourceHead)
  ) {
    throw new SecurityError("workflow_candidate", 503, "The signed pull request changed.");
  }
  if (
    identity.event === "merge_group" &&
    (candidate.kind !== "merge_group" ||
      candidate.ref !== identity.ref ||
      candidate.base_sha !== identity.targetHead ||
      candidate.source_sha !== identity.sourceHead)
  ) {
    throw new SecurityError("workflow_candidate", 503, "The signed merge group changed.");
  }
  await ensureStoredCheck(context, github, candidate, async () => {
    const current = await workflowCandidate({
      context,
      github,
      run,
      testedSha: identity.testedSha,
    });
    return current?.external_id === candidate.external_id;
  });
  const ready = await storedExternalId(context, candidate.external_id);
  if (!ready) {
    throw new SecurityError("check_pending", 503, "The signed submit check is unavailable.");
  }
  const bound = await bindWorkflowCheck(context, github, run, ready);
  await inheritVisualPlan(context, github, run, bound);
}

/** A terminal caller workflow settles only a check started by signed submit. */
export async function settlePreRunWorkflow(
  context: ApiContext,
  github: GitHubClient,
  webhook: VerifiedWebhook,
) {
  const configuration = context.configuration.workflowOwned;
  if (!configuration || webhook.event !== "workflow_run") return;
  if (!["requested", "in_progress", "completed"].includes(String(webhook.payload.action))) return;
  const event = object(webhook.payload.workflow_run);
  if (event.path !== configuration.callerWorkflowPath) return;
  const runId = numericId(event.id);
  const run = object(await github.request(`/repos/${github.repository}/actions/runs/${runId}`));
  if (
    typeof event.run_attempt === "number" &&
    Number.isSafeInteger(event.run_attempt) &&
    typeof run.run_attempt === "number" &&
    event.run_attempt < run.run_attempt
  ) {
    const historical = await completedHistoricalAttempt(github, run, event.run_attempt);
    if (
      historical.head_sha !== event.head_sha ||
      historical.path !== event.path ||
      historical.event !== event.event ||
      (webhook.payload.action === "completed" && historical.conclusion !== event.conclusion)
    ) {
      throw new SecurityError("workflow_identity", 503, "The prior workflow result changed.");
    }
    return "historical" as const;
  }
  if (
    numericId(run.id) !== runId ||
    typeof run.run_attempt !== "number" ||
    !Number.isSafeInteger(run.run_attempt) ||
    run.run_attempt < 1 ||
    run.run_attempt !== event.run_attempt ||
    run.head_sha !== event.head_sha ||
    run.path !== event.path ||
    run.event !== event.event ||
    run.path !== configuration.callerWorkflowPath ||
    numericId(object(run.repository).id) !== github.repositoryId ||
    (webhook.payload.action === "completed" &&
      (run.status !== "completed" || run.conclusion !== event.conclusion))
  ) {
    throw new SecurityError("workflow_identity", 503, "The workflow identity is unavailable.");
  }
  if (run.event === "workflow_dispatch") {
    const candidate = await mainWorkflowCandidate(context, github, runId, Number(run.run_attempt));
    if (!candidate) {
      throw new SecurityError(
        "workflow_candidate",
        503,
        "The signed main dispatch candidate is unavailable.",
      );
    }
    await recordPreRunCandidate(context, github, candidate);
  }
  let candidate: PreRunCheck | null;
  try {
    candidate = await workflowCandidate({
      context,
      github,
      run,
      allowTerminalSingleCandidate: webhook.payload.action === "completed",
    });
  } catch (error) {
    const historical = { context, github, run, action: String(webhook.payload.action) };
    if (
      !(error instanceof SecurityError) ||
      error.code !== "workflow_candidate" ||
      (!(await retireSupersededMainAttempt(historical)) &&
        !(await retireSupersededPullRequestAttempt(historical)) &&
        !(await retireUnboundTerminalPullRequestAttempt(context, github, run)) &&
        !(await uncreatedGonePullRequestAttemptIsHistorical(context, github, run)) &&
        !(await retireStaleUnboundPullRequestCheck(historical)) &&
        !(await uncreatedSupersededMainAttemptIsHistorical(context, github, run)))
    ) {
      throw error;
    }
    return "historical" as const;
  }
  if (!candidate || candidate.docs_only) return;
  if (
    candidate.state === "docs_complete" &&
    candidate.workflow_run_id === runId &&
    candidate.workflow_attempt === run.run_attempt
  )
    return;
  if (!candidate.check_id) return;
  if (!(await attemptCheck(context, runId, run.run_attempt))) {
    // A carried Gate job does not start a new visual attempt. Only an actual
    // signed Plan report or Submit can supersede the earlier visual check.
    if (candidate.workflow_run_id !== null) return;
    const unbound = await preRunResult(context, candidate);
    if (unbound.status === "completed") return;
  }
  let row = await bindWorkflowCheck(context, github, run, candidate);
  await inheritVisualPlan(context, github, run, row);
  row = (await attemptCheck(context, runId, Number(run.run_attempt))) ?? row;
  if (webhook.payload.action !== "completed" || row.state === "docs_complete") return;
  if (row.state === "failed") return;
  const materialized = await context.database
    .prepare(
      "SELECT 1 AS found FROM visonaut_runs WHERE project_id=? AND external_run_id=? AND attempt=? AND tested_sha=?",
    )
    .bind(context.configuration.projectId, runId, run.run_attempt, row.tested_sha)
    .first();
  if (materialized) return;
  if (row.state !== "active" || !row.check_id) {
    throw new SecurityError("pre_run_check", 503, "The candidate App check is not ready.");
  }
  const check = await preRunResult(context, row);
  if (check.status === "completed" && check.conclusion === "failure") {
    await context.database
      .prepare(
        "UPDATE pre_run_checks SET state='failed',updated_at=? WHERE external_id=? AND state='active'",
      )
      .bind(Date.now(), row.external_id)
      .run();
    return;
  }
  if (check.status !== "in_progress") {
    throw new SecurityError("pre_run_check", 409, "The current attempt check is already complete.");
  }
  // A signed submit stays eligible while Gate waits for review, even if Gate
  // makes the enclosing workflow fail before reconciliation finishes.
  const submitted = await successfulSubmittedJobs(context, github, run, row);
  if (submitted.successful && row.plan_visual_required === 1) return;
  const reason =
    row.plan_visual_required === null
      ? "The trusted Plan or signed Submit is missing. Missing Plan never means no visual work."
      : submitted.submitted
        ? "A capture or submit job did not complete successfully."
        : run.conclusion === "success"
          ? "The capture workflow finished without a signed Visonaut submit job."
          : `The capture workflow ended with ${String(run.conclusion)}.`;
  await failAttemptCheck({
    context,
    github,
    row,
    output: { title: "Visual capture did not complete", summary: reason },
  });
}
