import {
  createGitHubClient,
  numericId,
  SecurityError,
  persistWebhook,
  readMergeGroup,
  revokeGitHubAuthorization,
  verifyGitHubWebhook,
  type VerifiedWebhook,
} from "@visonaut/security";
import { assertion, atomic, ConflictError } from "@visonaut/service";
import {
  failedItemMessage,
  noteCause,
  type CountedCause,
  type FailedItem,
} from "../operations/failure.ts";
import { assertConfiguredProject, type ApiContext } from "./context.js";
import { integer, object, string } from "./input.js";
import { mergeBaseForHead } from "./merge.js";
import { candidateForWebhook, recordPreRunCandidate, settlePreRunWorkflow } from "./pre-run.js";
import { materializeWorkflowRun } from "./workflow-materialize.js";
import {
  afterRestoreSql,
  restoreCutoffSql,
  restoredDeliveryGuidSql,
  settledPayloadSql,
} from "../operations/recovery.ts";

interface AppLifecycle {
  action: string | null;
  actorId?: string;
  revokeSessions: boolean;
}

function assertWebhookScope(context: ApiContext, webhook: VerifiedWebhook): AppLifecycle | null {
  const { github, repositoryOwnerId } = context.configuration;
  const { event, payload } = webhook;
  if (event === "github_app_authorization") return null;
  if (event === "ping") {
    const hook = object(payload.hook);
    if (hook.type !== "App" || numericId(hook.app_id) !== github.appId) {
      throw new SecurityError("webhook_app", 403, "The webhook belongs to another GitHub App.");
    }
    return { action: null, revokeSessions: false };
  }
  const installation = object(payload.installation);
  if (numericId(installation.id) !== github.installationId) {
    throw new SecurityError(
      "webhook_installation",
      403,
      "The webhook belongs to another installation.",
    );
  }
  if (event !== "installation" && event !== "installation_repositories") {
    if (numericId(object(payload.repository).id) !== github.repositoryId) {
      throw new SecurityError(
        "webhook_repository",
        403,
        "The stored webhook belongs to a different configured repository.",
      );
    }
    return null;
  }
  if (
    numericId(installation.app_id) !== github.appId ||
    numericId(object(installation.account).id) !== repositoryOwnerId
  ) {
    throw new SecurityError(
      "webhook_installation",
      403,
      "The installation App or owner does not match this deployment.",
    );
  }
  const action = string(payload.action);
  const actorId = numericId(object(payload.sender).id);
  if (event === "installation") {
    if (
      !["created", "deleted", "suspend", "unsuspend", "new_permissions_accepted"].includes(action)
    ) {
      throw new SecurityError("webhook_action", 400, "The installation action is unsupported.");
    }
    return {
      action: `installation_${action}`,
      actorId,
      revokeSessions: action === "deleted" || action === "suspend",
    };
  }
  if (action !== "added" && action !== "removed") {
    throw new SecurityError(
      "webhook_action",
      400,
      "The repository installation action is unsupported.",
    );
  }
  const added = repositoryIds(payload.repositories_added);
  const removed = repositoryIds(payload.repositories_removed);
  if (added.includes(github.repositoryId) && removed.includes(github.repositoryId)) {
    throw new SecurityError("webhook_repositories", 400, "The repository change is inconsistent.");
  }
  const affected = action === "removed" ? removed : added;
  if (!affected.includes(github.repositoryId)) return { action: null, revokeSessions: false };
  return {
    action: `installation_repository_${action}`,
    actorId,
    revokeSessions: action === "removed",
  };
}

function repositoryIds(value: unknown) {
  if (!Array.isArray(value) || value.length > 1000) {
    throw new SecurityError("webhook_repositories", 400, "The repository change list is invalid.");
  }
  return value.map((repository) => numericId(object(repository).id));
}

async function settleAppLifecycle(
  context: ApiContext,
  webhook: VerifiedWebhook,
  lifecycle: AppLifecycle,
) {
  const { database } = context;
  const identity = [webhook.deliveryId, webhook.event, webhook.payloadDigest];
  const stored =
    "EXISTS(SELECT 1 FROM github_webhook_delivery WHERE delivery_id=? AND event=? AND payload_digest=?)";
  const pending =
    "EXISTS(SELECT 1 FROM github_webhook_delivery WHERE delivery_id=? AND event=? AND payload_digest=? AND processed_at IS NULL)";
  await atomic(database, [
    assertion(database, stored, identity),
    // The pending guard is in the same transaction as settlement. A delayed replay
    // cannot revoke a new session created after this delivery already completed.
    ...(lifecycle.revokeSessions
      ? [database.prepare(`DELETE FROM session WHERE ${pending}`).bind(...identity)]
      : []),
    ...(lifecycle.action && lifecycle.actorId
      ? [
          database
            .prepare(
              `INSERT OR IGNORE INTO auth_audit(id,user_id,action,created_at) SELECT ?,?,?,? WHERE ${pending}`,
            )
            .bind(
              `webhook:${webhook.deliveryId}`,
              lifecycle.actorId,
              lifecycle.action,
              webhook.receivedAt,
              ...identity,
            ),
        ]
      : []),
    database
      .prepare(
        `UPDATE github_webhook_delivery SET processed_at=?, payload_json=${settledPayloadSql} WHERE delivery_id=? AND event=? AND payload_digest=? AND processed_at IS NULL`,
      )
      .bind(Date.now(), ...identity),
  ]);
}

/**
 * The end of a later attempt decides if an earlier submitted attempt can still
 * complete. Checks during the later attempt can delay the next one by an hour.
 */
async function wakeEarlierAttempts(context: ApiContext, runId: string, attempt: number) {
  const waiting = await context.database
    .prepare(
      `UPDATE ingest_staged_runs SET reconcile_failures=0
        WHERE repository_id=? AND workflow_run_id=? AND workflow_attempt<?
          AND submitted_at IS NOT NULL AND retention_state='live'
          AND NOT EXISTS (SELECT 1 FROM visonaut_runs run WHERE run.id=ingest_staged_runs.id
            AND (run.active=0 OR run.state!='uploading'))
        RETURNING id`,
    )
    .bind(context.configuration.github.repositoryId, runId, attempt)
    .all<{ id: string }>();
  if (waiting.results.length) {
    await context.operations.send({ kind: "ingest" });
  }
}

export async function processWebhook(context: ApiContext, webhook: VerifiedWebhook) {
  await assertConfiguredProject(context);
  const lifecycle = assertWebhookScope(context, webhook);
  const fence = await context.database
    .prepare(
      `SELECT ${restoreCutoffSql} AS cutoff,${restoredDeliveryGuidSql("?")} AS restored,
        (SELECT received_at FROM github_webhook_delivery WHERE delivery_id=? AND event=? AND payload_digest=?) AS received_at`,
    )
    .bind(webhook.deliveryId, webhook.deliveryId, webhook.event, webhook.payloadDigest)
    .first<{ cutoff: number; restored: number; received_at: number | null }>();
  const cutoff = fence?.cutoff ?? 0;
  // A signed redelivery cannot renew the original durable receipt time.
  const restoredReceipt = fence?.received_at != null && fence.received_at <= cutoff;
  if (webhook.receivedAt <= cutoff || restoredReceipt || fence?.restored) {
    await context.database
      .prepare(
        `UPDATE github_webhook_delivery SET processed_at=COALESCE(processed_at,?),payload_json=${settledPayloadSql} WHERE delivery_id=? AND event=? AND payload_digest=?`,
      )
      .bind(Date.now(), webhook.deliveryId, webhook.event, webhook.payloadDigest)
      .run();
    return;
  }
  if (lifecycle) {
    await settleAppLifecycle(context, webhook, lifecycle);
    return;
  }
  // `webhookCanStartWork` must answer `true` for each case below that does more
  // than settle the receipt. A case that it does not name gets no receipt.
  if (webhook.event === "github_app_authorization" && webhook.payload.action === "revoked") {
    await revokeGitHubAuthorization(context.database, webhook);
    return;
  }
  if (webhook.event === "push" && context.configuration.workflowOwned) {
    const github = await createGitHubClient(context.configuration.github);
    const candidate = await candidateForWebhook(github, webhook);
    if (candidate) {
      await recordPreRunCandidate(context, github, candidate);
    }
  }
  if (webhook.event === "merge_group") {
    if (webhook.payload.action === "checks_requested") {
      const group = readMergeGroup(webhook);
      await context.database
        .prepare(
          "INSERT INTO ingest_merge_groups (head_sha, metadata_json, delivery_id) VALUES (?, ?, ?) ON CONFLICT(head_sha) DO UPDATE SET metadata_json = excluded.metadata_json, delivery_id = excluded.delivery_id, active = 1",
        )
        .bind(group.headSha, JSON.stringify(group), webhook.deliveryId)
        .run();
      if (context.configuration.workflowOwned) {
        const github = await createGitHubClient(context.configuration.github);
        const candidate = await candidateForWebhook(github, webhook);
        if (candidate) await recordPreRunCandidate(context, github, candidate);
      }
    } else if (webhook.payload.action === "destroyed") {
      const group = object(webhook.payload.merge_group);
      const headSha = string(group.head_sha, 40);
      await context.database
        .prepare("UPDATE ingest_merge_groups SET active = 0 WHERE head_sha = ?")
        .bind(headSha)
        .run();
      const runs = await context.database
        .prepare(
          "SELECT id FROM visonaut_runs WHERE project_id = ? AND tested_sha = ? AND kind = 'merge_group' AND active = 1",
        )
        .bind(context.configuration.projectId, headSha)
        .all<{ id: string }>();
      for (const run of runs.results) {
        await context.service.retireRun({
          runId: run.id,
          now: Date.now(),
          reason: "merge-group-destroyed",
        });
      }
    }
  }
  if (webhook.event === "check_run" && webhook.payload.action === "completed") {
    const check = object(webhook.payload.check_run);
    if (
      context.configuration.workflowOwned &&
      check.name === context.configuration.workflowOwned.submitJobName &&
      check.status === "completed" &&
      check.conclusion === "success" &&
      object(check.app).id === 15368
    ) {
      const staged = await context.database
        .prepare(`SELECT id FROM ingest_staged_runs WHERE repository_id=?
          AND submit_check_run_id=? AND submit_job_name=? AND submitted_at IS NOT NULL
          AND retention_state='live' AND json_extract(submit_verified_json,'$.sourceHead')=?
          AND ${afterRestoreSql("ingest_staged_runs.created_at")}`)
        .bind(
          context.configuration.github.repositoryId,
          String(check.id),
          String(check.name),
          String(check.head_sha),
        )
        .first();
      // The event only wakes reconciliation; REST still verifies the complete signed job set.
      if (staged) {
        await context.operations.send({ kind: "ingest" });
      }
    }
  }
  if (webhook.event === "workflow_run") {
    const workflow = object(webhook.payload.workflow_run);
    const runId = String(integer(workflow.id, 1));
    const attempt = integer(workflow.run_attempt, 1);
    let historical = false;
    if (context.configuration.workflowOwned) {
      const github = await createGitHubClient(context.configuration.github);
      historical = (await settlePreRunWorkflow(context, github, webhook)) === "historical";
    }
    if (!historical) {
      if (context.configuration.workflowOwned && workflow.status === "completed") {
        await wakeEarlierAttempts(context, runId, attempt);
      }
      if (
        context.configuration.workflowOwned &&
        workflow.status === "completed" &&
        workflow.conclusion === "success"
      ) {
        const staged = await context.database
          .prepare(
            "SELECT id FROM ingest_staged_runs WHERE repository_id = ? AND workflow_run_id = ? AND workflow_attempt = ? AND submitted_at IS NOT NULL",
          )
          .bind(context.configuration.github.repositoryId, runId, attempt)
          .all<{ id: string }>();
        for (const row of staged.results) {
          await materializeWorkflowRun(context, row.id);
        }
      }
    }
  }
  if (webhook.event === "pull_request") {
    const number = integer(webhook.payload.number, 1);
    const github = await createGitHubClient(context.configuration.github);
    const pull = object(await github.request(`/repos/${github.repository}/pulls/${number}`));
    const testedSha = typeof pull.merge_commit_sha === "string" ? pull.merge_commit_sha : null;
    const runs = await context.database
      .prepare(
        "SELECT id, tested_sha FROM visonaut_runs WHERE project_id = ? AND lineage_key = ? AND active = 1",
      )
      .bind(context.configuration.projectId, `pr:${number}`)
      .all<{ id: string; tested_sha: string }>();
    const changedRuns = runs.results.filter(
      (run) => pull.state !== "closed" && testedSha && run.tested_sha !== testedSha,
    );
    let sourceSha: string | null = null;
    if (changedRuns.length) {
      const mergeRef = object(
        await github.request(`/repos/${github.repository}/git/ref/pull/${number}/merge`),
      );
      const currentHead = object(pull.head).sha;
      if (
        !testedSha ||
        !/^[a-f0-9]{40}$/.test(testedSha) ||
        typeof currentHead !== "string" ||
        !/^[a-f0-9]{40}$/.test(currentHead) ||
        object(mergeRef.object).sha !== testedSha
      ) {
        throw new SecurityError("merge_not_ready", 503, "The pull request merge is not ready.");
      }
      sourceSha = currentHead;
    }
    for (const run of runs.results) {
      const sameHead =
        testedSha &&
        sourceSha &&
        run.tested_sha !== testedSha &&
        (await mergeBaseForHead(github, run.tested_sha, sourceSha));
      if (pull.state === "closed" || (testedSha && run.tested_sha !== testedSha && !sameHead)) {
        try {
          await context.service.retireRun({
            runId: run.id,
            now: Date.now(),
            reason: pull.state === "closed" ? "pull-request-closed" : "replaced",
          });
        } catch (error) {
          if (error instanceof ConflictError) continue;
          throw error;
        }
      }
    }
    if (context.configuration.workflowOwned) {
      const candidate = await candidateForWebhook(github, webhook, pull);
      if (candidate) await recordPreRunCandidate(context, github, candidate);
    }
  }
  await context.database
    .prepare(
      `UPDATE github_webhook_delivery SET processed_at = ?, payload_json = ${settledPayloadSql} WHERE delivery_id = ? AND payload_digest = ?`,
    )
    .bind(Date.now(), webhook.deliveryId, webhook.payloadDigest)
    .run();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Says if `processWebhook` can do more for a webhook than settle its receipt.
 * A webhook with the answer `false` gets no receipt, so no row shows work that
 * this list does not name. Add each new case of the handler here, and return
 * `false` only where the handler does no read of GitHub and no other write.
 */
function webhookCanStartWork(
  webhook: VerifiedWebhook,
  configuration: ApiContext["configuration"],
): boolean {
  const { event, payload } = webhook;
  const { workflowOwned } = configuration;
  // The Queue and the run pages read the title from the stored receipt.
  if (event === "pull_request") return true;
  if (event === "workflow_run") return true;
  if (event === "merge_group") return true;
  if (event === "installation") return true;
  if (event === "installation_repositories") return true;
  if (event === "github_app_authorization") return true;
  if (event === "push") {
    // `candidateForWebhook` makes a candidate only from a push to main.
    return workflowOwned != null && payload.ref === "refs/heads/main";
  }
  if (event === "check_run") {
    if (payload.action !== "completed") return false;
    const check = payload.check_run;
    // The handler throws for a check that is not an object. Keep that receipt.
    if (!isRecord(check)) return true;
    if (!workflowOwned) return false;
    // Only the successful end of the Submit job can wake ingestion.
    return (
      check.name === workflowOwned.submitJobName &&
      check.status === "completed" &&
      check.conclusion === "success"
    );
  }
  // The handler only settles the receipt of `ping`, and it names no other event.
  return false;
}

export async function receiveWebhook(
  request: Request,
  context: ApiContext,
  lifetime: { waitUntil(promise: Promise<unknown>): void },
) {
  const webhook = await verifyGitHubWebhook({
    request,
    secret: context.configuration.webhookSecret,
    repositoryId: context.configuration.github.repositoryId,
  });
  // The first read of D1 comes after the signature check.
  await assertConfiguredProject(context);
  assertWebhookScope(context, webhook);
  if (!webhookCanStartWork(webhook, context.configuration)) {
    // This line is the only record of the delivery. `verifyGitHubWebhook` fixed
    // the form of both values, and no value of the payload is on the line.
    console.log(
      JSON.stringify({
        event: "webhook-no-work",
        githubEvent: webhook.event,
        deliveryId: webhook.deliveryId,
      }),
    );
    return Response.json({ received: true }, { status: 202 });
  }
  const stored = await persistWebhook(context.database, webhook);
  if (!stored.processed) {
    lifetime.waitUntil(
      processWebhook(context, webhook).catch(() => {
        console.error(
          JSON.stringify({ event: "webhook-processing-pending", deliveryId: webhook.deliveryId }),
        );
      }),
    );
  }
  return Response.json({ received: true }, { status: 202 });
}

interface StoredDelivery {
  delivery_id: string;
  event: string;
  payload_digest: string;
  payload_json: string;
  received_at: number;
}

/**
 * The subject of a delivery that the step could not end. The ID and the event
 * have the form that `verifyGitHubWebhook` fixed. Of the payload, only an
 * action of lowercase words and the numbers of a workflow run are on the line.
 */
function failedDelivery(
  row: StoredDelivery,
  payload: Record<string, unknown> | null,
  error: unknown,
) {
  const subject: FailedItem["subject"] = { deliveryId: row.delivery_id, event: row.event };
  const action = payload?.action;
  if (typeof action === "string" && /^[a-z_]{1,40}$/.test(action)) {
    subject.action = action;
  }
  const workflow = payload && isRecord(payload.workflow_run) ? payload.workflow_run : null;
  if (workflow && Number.isSafeInteger(workflow.id) && Number.isSafeInteger(workflow.run_attempt)) {
    subject.workflowRunId = Number(workflow.id);
    subject.workflowAttempt = Number(workflow.run_attempt);
  }
  const message = failedItemMessage(error);
  return message ? { subject, message } : { subject };
}

export async function reconcileWebhooks(
  context: ApiContext,
  limit = 25,
): Promise<{
  checked: number;
  pending: string[];
  causes?: CountedCause[];
  items?: FailedItem[];
}> {
  const rows = await context.database
    .prepare(
      "SELECT delivery_id, event, payload_digest, payload_json, received_at FROM github_webhook_delivery WHERE processed_at IS NULL ORDER BY last_attempt_at, received_at LIMIT ?",
    )
    .bind(Math.min(limit, 100))
    .all<StoredDelivery>();
  const pending: string[] = [];
  const report: { causes?: CountedCause[]; items?: FailedItem[] } = {};
  for (const row of rows.results) {
    let payload: Record<string, unknown> | null = null;
    try {
      payload = object(JSON.parse(row.payload_json));
      await processWebhook(context, {
        deliveryId: row.delivery_id,
        event: row.event,
        payloadDigest: row.payload_digest,
        payload,
        receivedAt: row.received_at,
      });
    } catch (error) {
      noteCause(report, error);
      pending.push(row.delivery_id);
      report.items ??= [];
      report.items.push(failedDelivery(row, payload, error));
    } finally {
      await context.database
        .prepare("UPDATE github_webhook_delivery SET last_attempt_at = ? WHERE delivery_id = ?")
        .bind(Date.now(), row.delivery_id)
        .run();
    }
  }
  return { checked: rows.results.length, pending, causes: report.causes, items: report.items };
}
