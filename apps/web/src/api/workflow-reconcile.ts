import {
  captureJobNames,
  digestJson,
  FIXED_DIGEST,
  type CapturePageIndex,
  type VerifiedDiscoveryEvidence,
} from "@visonaut/protocol";
import {
  createGitHubClient,
  SecurityError,
  type GitHubClient,
  type VerifiedRun,
} from "@visonaut/security";
import { IncompleteError } from "@visonaut/service";
import type { ApiContext } from "./context.js";
import { object } from "./input.js";
import {
  completeWorkflowJobs,
  jobExecutedInAttempt,
  verifyCarriedExecution,
  workflowAttempt,
} from "./jobs.js";
import { readStagedIndex, stagedManifestEvidence } from "./workflow-evidence.ts";
import { discoveryEvidence } from "./receipts.js";

interface StagedRun {
  id: string;
  repository_id: string;
  workflow_run_id: string;
  workflow_attempt: number;
  tested_sha: string;
  workflow_source_digest: string;
  caller_workflow_path: string;
  reusable_workflow_ref: string;
  // The historic column stores the complete capture job name template.
  capture_job_prefix: string;
  submit_job_name: string;
  verified_json: string;
  submit_job_id: string | null;
  submit_verified_json: string | null;
  submitted_at: number | null;
  retention_state: "live" | "deleting" | "deleted";
}

interface StagedBundle {
  run_id: string;
  job_id: string;
  check_run_id: string;
  shard_key: string;
  job_name: string;
  verified_json: string;
  manifest_digest: string | null;
  manifest_object_key: string | null;
  complete: number | null;
  source_attempt: number;
  source_verified_json: string;
}

export interface ReconciledBundle {
  key: string;
  sourceRunId: string;
  sourceAttempt: number;
  jobId: string;
  manifestDigest: string;
  /** The page index that the Submit job sent. Its digest is the manifest digest. */
  index: CapturePageIndex;
  manifestObjectKey: string;
  /** The bytes of the distinct row images, that the Submit staging computed from the same pages. */
  declaredBytes: number;
  evidence: VerifiedDiscoveryEvidence;
}

function verifiedRun(value: string): VerifiedRun {
  return object(JSON.parse(value)) as unknown as VerifiedRun;
}

function sameSource(left: VerifiedRun, right: VerifiedRun) {
  return (
    left.repositoryId === right.repositoryId &&
    left.workflowRunId === right.workflowRunId &&
    left.testedSha === right.testedSha &&
    left.planDigest === right.planDigest &&
    left.event === right.event &&
    left.ref === right.ref &&
    left.sourceHead === right.sourceHead &&
    left.targetHead === right.targetHead &&
    left.pullRequestNumber === right.pullRequestNumber
  );
}

function successfulJob(
  job: Record<string, unknown>,
  name: string,
  run: StagedRun,
  sourceHead: string,
) {
  if (
    job.name !== name ||
    job.status !== "completed" ||
    job.conclusion !== "success" ||
    !Number.isSafeInteger(job.id) ||
    !Number.isSafeInteger(job.run_id) ||
    String(job.run_id) !== run.workflow_run_id ||
    job.head_sha !== sourceHead ||
    !Number.isSafeInteger(job.run_attempt) ||
    Number(job.run_attempt) < 1 ||
    Number(job.run_attempt) > run.workflow_attempt
  ) {
    throw new IncompleteError(`A successful trusted job named ${name} is required.`);
  }
}

async function stagedBundle(
  context: ApiContext,
  github: GitHubClient,
  run: StagedRun,
  submit: VerifiedRun,
  bundle: StagedBundle,
  key: string,
  name: string,
  workflowHeadSha: string,
): Promise<ReconciledBundle> {
  const identity = verifiedRun(bundle.verified_json);
  const source = verifiedRun(bundle.source_verified_json);
  if (
    !sameSource(identity, submit) ||
    !sameSource(source, submit) ||
    identity.workflowAttempt !== bundle.source_attempt ||
    identity.jobId !== bundle.job_id ||
    identity.checkRunId !== bundle.check_run_id ||
    identity.shardKey !== key ||
    bundle.shard_key !== key ||
    bundle.job_name !== name ||
    bundle.complete !== 1 ||
    !bundle.manifest_digest ||
    !bundle.manifest_object_key
  ) {
    throw new IncompleteError("The staged bundle lost its signed job or source identity.");
  }
  const stored = await stagedManifestEvidence(context, bundle.run_id, bundle.job_id);
  const index = await readStagedIndex(context, stored);
  if (
    stored.manifest_digest !== bundle.manifest_digest ||
    index.job.id !== bundle.job_id ||
    index.job.attempt !== bundle.source_attempt
  ) {
    throw new IncompleteError("The staged page index no longer matches trusted job evidence.");
  }
  const evidence = await discoveryEvidence({
    github,
    job: {
      workflowRunId: run.workflow_run_id,
      workflowAttempt: bundle.source_attempt,
      testedSha: run.tested_sha,
      jobId: bundle.job_id,
      shardKey: key,
    },
    // A page index names no executor: the signed Submit job is the one producer.
    plan: { discovery: { executorDigest: FIXED_DIGEST } },
    workflowHeadSha,
  });
  if (!evidence || evidence.manifestDigest !== bundle.manifest_digest) {
    throw new IncompleteError("One matching trusted upload receipt is required.");
  }
  return {
    key,
    sourceRunId: bundle.run_id,
    sourceAttempt: bundle.source_attempt,
    jobId: bundle.job_id,
    manifestDigest: bundle.manifest_digest,
    index,
    manifestObjectKey: stored.manifest_object_key,
    declaredBytes: stored.declared_bytes,
    evidence,
  };
}

const bundleSql = `
  SELECT bundle.*, manifest.manifest_digest, manifest.manifest_object_key,
         manifest.complete, source.workflow_attempt AS source_attempt,
         source.verified_json AS source_verified_json
  FROM ingest_staged_bundles AS bundle
  JOIN ingest_staged_runs AS source ON source.id = bundle.run_id
  LEFT JOIN ingest_staged_manifests AS manifest
    ON manifest.run_id = bundle.run_id AND manifest.job_id = bundle.job_id
`;

/**
 * A later attempt ran a required visual job again and ended, so no later check
 * can prove the signed attempt again. Only a new signed Submit can.
 */
export class ReplacedAttemptError extends IncompleteError {}

/** A later attempt may retain the signed visual jobs while rerunning unrelated work. */
export async function verifiedWorkflowContinuation(
  context: ApiContext,
  github: GitHubClient,
  submit: VerifiedRun,
) {
  const configuration = context.configuration.workflowOwned;
  if (!configuration) {
    throw new IncompleteError("The trusted workflow is unavailable.");
  }
  const current = object(
    await github.request(`/repos/${github.repository}/actions/runs/${submit.workflowRunId}`),
  );
  if (
    !Number.isSafeInteger(current.id) ||
    String(current.id) !== submit.workflowRunId ||
    !Number.isSafeInteger(current.run_attempt) ||
    Number(current.run_attempt) < submit.workflowAttempt ||
    current.head_sha !== submit.sourceHead ||
    current.path !== configuration.callerWorkflowPath
  ) {
    throw new IncompleteError(
      "The workflow attempt or source head changed. Start a new capture attempt.",
    );
  }
  if (current.run_attempt === submit.workflowAttempt) {
    return current;
  }
  const captureNames = captureJobNames(configuration.captureJobName);
  const required = (job: Record<string, unknown>) =>
    job.name === "Plan" ||
    job.name === configuration.submitJobName ||
    (typeof job.name === "string" && captureNames.shard(job.name) !== undefined);
  const original = (
    await completeWorkflowJobs(github, submit.workflowRunId, submit.workflowAttempt)
  ).filter(required);
  const carried = (
    await completeWorkflowJobs(github, submit.workflowRunId, Number(current.run_attempt))
  ).filter(required);
  // A later attempt that still runs can sign its own Submit.
  if (
    current.status === "completed" &&
    carried.some(
      (job) => job.conclusion !== "success" || jobExecutedInAttempt(job, current.run_started_at),
    )
  ) {
    throw new ReplacedAttemptError("A later workflow attempt ran a required visual job again.");
  }
  if (
    !original.some((job) => job.name === "Plan") ||
    !original.some((job) => job.name === configuration.submitJobName) ||
    original.length !== carried.length ||
    new Set(original.map((job) => job.name)).size !== original.length ||
    new Set(carried.map((job) => job.name)).size !== carried.length
  ) {
    throw new IncompleteError("The later workflow attempt changed the required visual jobs.");
  }
  for (const source of original) {
    const wrapper = carried.find((job) => job.name === source.name);
    if (!wrapper || !Number.isSafeInteger(source.id) || !Number.isSafeInteger(source.run_attempt)) {
      throw new IncompleteError("The later workflow attempt lost a required visual job.");
    }
    await verifyCarriedExecution(github, String(source.id), wrapper, {
      workflowRunId: submit.workflowRunId,
      workflowAttempt: Number(current.run_attempt),
      sourceAttempt: Number(source.run_attempt),
      sourceHead: submit.sourceHead,
      jobName: String(source.name),
      attemptStartedAt: current.run_started_at,
    });
  }
  // A retry that starts during these reads must be checked on the next pass.
  const checked = await workflowAttempt(github, {
    ...submit,
    workflowAttempt: Number(current.run_attempt),
  });
  if (checked.path !== configuration.callerWorkflowPath) {
    throw new IncompleteError("The caller workflow path changed during reconciliation.");
  }
  return current;
}

/** Resolve only the matrix proved by successful signed capture and submit jobs. */
export async function reconcileWorkflowJobSet(context: ApiContext, stagedRunId: string) {
  const configuration = context.configuration.workflowOwned;
  if (!configuration) {
    throw new SecurityError("workflow_configuration", 503, "The trusted workflow is unavailable.");
  }
  const run = await context.database
    .prepare("SELECT * FROM ingest_staged_runs WHERE id = ?")
    .bind(stagedRunId)
    .first<StagedRun>();
  if (
    !run ||
    run.retention_state !== "live" ||
    run.repository_id !== context.configuration.github.repositoryId ||
    run.submitted_at === null ||
    !run.submit_job_id ||
    !run.submit_verified_json ||
    run.caller_workflow_path !== configuration.callerWorkflowPath ||
    run.capture_job_prefix !== configuration.captureJobName ||
    run.submit_job_name !== configuration.submitJobName
  ) {
    throw new IncompleteError("The configured workflow has no matching signed submit intent.");
  }
  const submit = verifiedRun(run.submit_verified_json);
  if (
    submit.jobId !== run.submit_job_id ||
    submit.workflowAttempt !== run.workflow_attempt ||
    submit.workflowRunId !== run.workflow_run_id ||
    submit.testedSha !== run.tested_sha ||
    submit.planDigest !== run.workflow_source_digest
  ) {
    throw new IncompleteError("The signed submit intent does not match the workflow attempt.");
  }
  const github = await createGitHubClient(context.configuration.github);
  const latest = await verifiedWorkflowContinuation(context, github, submit);
  // Read the signed attempt even when unrelated work has since been rerun.
  const attempt =
    Number(latest.run_attempt) > 1 ? await workflowAttempt(github, submit, true) : latest;
  // Gate may still be running or may fail while a visual review is pending.
  // The signed submit and every required capture job must succeed below.
  if (attempt.path !== run.caller_workflow_path) {
    throw new IncompleteError("The caller workflow path changed.");
  }
  const attemptJobs = await completeWorkflowJobs(github, run.workflow_run_id, run.workflow_attempt);
  const submitJobs = attemptJobs.filter((job) => job.name === run.submit_job_name);
  if (submitJobs.length !== 1 || !submitJobs[0]) {
    throw new IncompleteError("The unique trusted submit job is unavailable.");
  }
  successfulJob(submitJobs[0], run.submit_job_name, run, submit.sourceHead);
  if (
    String(submitJobs[0].id) !== run.submit_job_id ||
    submitJobs[0].run_attempt !== run.workflow_attempt ||
    !attemptJobs.some((job) => job.id === submitJobs[0]?.id)
  ) {
    throw new IncompleteError("The signed submit job is not the final successful job.");
  }
  const captureNames = captureJobNames(run.capture_job_prefix);
  const captureJobs = attemptJobs.filter(
    (job) => typeof job.name === "string" && captureNames.shard(job.name) !== undefined,
  );
  if (!captureJobs.length) {
    throw new IncompleteError("The workflow attempt has no required capture jobs.");
  }
  const staged = await context.database
    .prepare(
      `${bundleSql} WHERE bundle.run_id = ? AND bundle.job_id = ? AND bundle.shard_key = 'combined'`,
    )
    .bind(run.id, run.submit_job_id)
    .first<StagedBundle>();
  if (!staged) {
    throw new IncompleteError("The signed Submit job has no complete combined bundle.");
  }
  const combined = await stagedBundle(
    context,
    github,
    run,
    submit,
    staged,
    "combined",
    run.submit_job_name,
    submit.sourceHead,
  );
  const sources = combined.index.sources;
  if (
    sources.length !== captureJobs.length ||
    new Set(sources.map((source) => source.shardKey)).size !== sources.length
  ) {
    throw new IncompleteError("The page index does not cover every required capture job.");
  }
  const names = new Set<string>();
  for (const job of captureJobs) {
    const name = String(job.name);
    if (names.has(name)) {
      throw new IncompleteError("The workflow has duplicate capture job names.");
    }
    names.add(name);
    successfulJob(job, name, run, submit.sourceHead);
    const key = captureNames.shard(name);
    if (!key) {
      throw new IncompleteError("The capture job name has no matching shard key.");
    }
    const source = sources.find((entry) => entry.shardKey === key && entry.jobName === name);
    if (!source || source.workflowAttempt > run.workflow_attempt) {
      throw new IncompleteError("A required capture source is absent or stale.");
    }
    if (jobExecutedInAttempt(job, attempt.run_started_at)) {
      if (
        source.workflowAttempt !== run.workflow_attempt ||
        String(job.id) !== source.jobId ||
        !attemptJobs.some((entry) => entry.id === job.id)
      ) {
        throw new IncompleteError("A rerun visual shard needs fresh evidence from this attempt.");
      }
    } else {
      await verifyCarriedExecution(github, source.jobId, job, {
        workflowRunId: run.workflow_run_id,
        workflowAttempt: run.workflow_attempt,
        sourceAttempt: source.workflowAttempt,
        sourceHead: submit.sourceHead,
        jobName: name,
        attemptStartedAt: attempt.run_started_at,
      });
    }
    const artifact = object(
      await github.request(`/repos/${github.repository}/actions/artifacts/${source.artifactId}`),
    );
    if (
      String(artifact.id) !== source.artifactId ||
      artifact.expired !== false ||
      artifact.name !== source.artifactName ||
      source.artifactName !==
        `visonaut-capture-${run.workflow_run_id}-${source.workflowAttempt}-${key}` ||
      String(object(artifact.workflow_run).id) !== run.workflow_run_id
    ) {
      throw new IncompleteError(
        "A verified source artifact is unavailable. Rerun all visual jobs.",
      );
    }
  }
  const bundles: ReconciledBundle[] = [combined];
  const currentBundles = await context.database
    .prepare("SELECT job_id FROM ingest_staged_bundles WHERE run_id = ?")
    .bind(run.id)
    .all<{ job_id: string }>();
  if (
    currentBundles.results.length !== 1 ||
    currentBundles.results[0]?.job_id !== run.submit_job_id
  ) {
    throw new IncompleteError("Only the signed Submit job may stage capture data.");
  }
  const current = await verifiedWorkflowContinuation(context, github, submit);
  if (current.path !== run.caller_workflow_path) {
    throw new IncompleteError("The caller workflow path changed during reconciliation.");
  }
  return {
    run,
    submit,
    bundles,
    jobSetDigest: await digestJson({
      source: run.workflow_source_digest,
      jobs: bundles
        .map(({ key, sourceAttempt, jobId, manifestDigest }) => ({
          key,
          sourceAttempt,
          jobId,
          manifestDigest,
        }))
        .sort((left, right) => left.key.localeCompare(right.key)),
    }),
  };
}
