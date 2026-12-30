import {
  closedRunRetentionMs,
  ConflictError,
  releaseReviewRows,
  reviewRowsCandidateSql,
} from "@visonaut/service";
import { recordEvent } from "./common.ts";
import { noteCause } from "./failure.ts";
import type { OperationReport, OperationsContext } from "./types.ts";

const cursorId = "review-row-retention";
const walkIntervalMs = 24 * 60 * 60 * 1000;

/** The last run of the walk, or the time of the next walk. */
type Walk = { createdAt: number; id: string } | { nextAt: number };

async function readWalk(context: OperationsContext): Promise<Walk | null> {
  const row = await context.database
    .prepare("SELECT value FROM operations_cursors WHERE id=?")
    .bind(cursorId)
    .first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}

async function saveWalk(context: OperationsContext, walk: Walk) {
  await context.database
    .prepare(
      "INSERT INTO operations_cursors(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
    )
    .bind(cursorId, JSON.stringify(walk))
    .run();
}

const failureAlert = { kind: "review-row-retention", code: "release-failed" } as const;

/**
 * Close the failure alerts of the runs that this pass deferred with no error,
 * and of each run with no row left. Such a run is no candidate again, so an
 * update that failed in an earlier pass has no other retry.
 */
async function resolveFailureAlerts(context: OperationsContext, deferred: string[]) {
  await context.database
    .prepare(
      `UPDATE operations_events SET resolved_at=? WHERE kind=? AND code=? AND resolved_at IS NULL
        AND (subject_id IN (SELECT value FROM json_each(?)) OR EXISTS(SELECT 1 FROM visonaut_runs run
          WHERE run.id=operations_events.subject_id AND run.review_rows_state='deleted'))`,
    )
    .bind(context.now(), failureAlert.kind, failureAlert.code, JSON.stringify(deferred))
    .run();
}

/**
 * Delete the comparison rows and the decisions of the closed runs that nothing
 * needs, at most `objectsPerStep` rows in each pass. The walk goes from the
 * newest run to the oldest, because a copied decision keeps its older source.
 * A run that something needs stays a candidate, so a new walk starts only one
 * day after the last one: the passes between read one cursor row.
 */
export async function releaseClosedReviewRows(
  context: OperationsContext,
): Promise<OperationReport> {
  const { database, budget } = context;
  const report: OperationReport = { completed: [], deferred: [], attention: [], hasMore: false };
  const walk = await readWalk(context);
  if (walk && "nextAt" in walk && walk.nextAt > context.now()) return report;
  const after = walk && "id" in walk ? walk : null;
  const candidates = await database
    .prepare(
      `SELECT run.id,run.created_at FROM visonaut_runs run
      WHERE run.review_rows_state IS NOT 'deleted' AND ${reviewRowsCandidateSql}
        ${after ? "AND (run.created_at,run.id)<(?,?)" : ""}
      ORDER BY run.created_at DESC,run.id DESC LIMIT ?`,
    )
    .bind(
      context.now() - closedRunRetentionMs,
      ...(after ? [after.createdAt, after.id] : []),
      budget.tasksPerStep,
    )
    .all<{ id: string; created_at: number }>();
  const runs = candidates.results ?? [];
  let remaining = budget.objectsPerStep;
  let position = after;
  for (const run of runs) {
    if (remaining < 1) {
      report.hasMore = true;
      break;
    }
    try {
      const { deleted, complete } = await releaseReviewRows(database, {
        runId: run.id,
        now: context.now(),
        limit: remaining,
      });
      remaining -= deleted;
      if (!complete) {
        // The next pass continues with this run.
        report.deferred.push(run.id);
        report.hasMore = true;
        break;
      }
      report.completed.push(run.id);
    } catch (error) {
      if (error instanceof ConflictError) {
        report.deferred.push(run.id);
      } else {
        noteCause(report, error);
        await recordEvent(database, { ...failureAlert, subject: run.id, now: context.now() });
        report.attention.push(run.id);
      }
    }
    position = { createdAt: run.created_at, id: run.id };
  }
  await resolveFailureAlerts(context, report.deferred);
  report.hasMore ||= runs.length === budget.tasksPerStep;
  if (!report.hasMore) {
    await saveWalk(context, { nextAt: context.now() + walkIntervalMs });
  } else if (position && position !== after) {
    await saveWalk(context, position);
  }
  return report;
}
