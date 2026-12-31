import { assertion, atomic, ConflictError, IncompleteError, statement } from "./database.ts";
import {
  statusRunEligibleSql,
  reviewStatus,
  comparisonReviewCountsSql,
  type ReviewCounts,
} from "./review-status.ts";
import { statusIntentStatements } from "./work.ts";
import type { StatusDelivery } from "./work.ts";
import type { Database, Result, SqlValue } from "./database.ts";
import type { Service } from "./service.ts";
import type { ComparisonRow, ProjectRow, RunRow } from "./types.ts";
import { projectGuard } from "./run-guards.ts";
import { commandStateReads } from "./review-commands.ts";

async function readRows<T>(database: Database, sql: string, values: SqlValue[] = []) {
  return (await statement(database, sql, values).all<T>()).results ?? [];
}

async function readOne<T>(database: Database, sql: string, values: SqlValue[] = []) {
  const row = await statement(database, sql, values).first<T>();
  if (!row) {
    throw new IncompleteError("The requested record does not exist.");
  }
  return row;
}

/** The first row of a batch result. The SELECT of the result defines its shape. */
function firstRow<T>(result: Result | undefined) {
  return result?.results?.[0] as T | undefined;
}

/** The rows of a run that a caller of the status reader already has. */
export interface LoadedStatusRows {
  run?: RunRow;
  comparison?: ComparisonRow | null;
  project?: ProjectRow;
  /** The review counts of `comparison`. */
  counts?: ReviewCounts;
  /** True when the promotion in force of `project` is of `comparison`. */
  currentPromotion?: boolean;
}

/**
 * The review status of a run. A caller that has the run, its comparison, or
 * its project gives them in `loaded`, and the reader reads only the missing
 * rows. The same reader sets the GitHub check, so the order of the rules
 * below does not depend on `loaded`.
 */
export async function readRunStatus(
  service: Service,
  runId: string,
  loaded: LoadedStatusRows = {},
) {
  const run = loaded.run?.id === runId ? loaded.run : await service.run(runId);
  // A caller can have another comparison of the run, such as a historical one.
  const readComparison = async (id: string) =>
    loaded.comparison?.id === id ? loaded.comparison : service.comparison(id);
  const initial = reviewStatus({ run });
  if (initial.status === "passed") {
    const comparison = run.comparison_id ? await readComparison(run.comparison_id) : undefined;
    return { run, comparison, ...initial };
  }
  // A closed run needs no more reads.
  if (!run.active || initial.status === "incomplete") {
    return { run, ...initial };
  }
  if (initial.status === "failed") {
    const failures = await readRows<{ id: string; last_error: string | null }>(
      service.database,
      "SELECT id, json_extract(detail_json, '$.reason') AS last_error FROM visonaut_audit WHERE run_id = ? AND action = 'capture-failed' ORDER BY created_at DESC, id LIMIT 1",
      [run.id],
    );
    return { run, ...initial, failures };
  }
  if (!run.comparison_id) throw new IncompleteError("The run comparison is missing.");
  const comparison = await readComparison(run.comparison_id);
  const preliminary = reviewStatus({ run, comparison });
  if (preliminary.status === "needs-recompare") return { run, comparison, ...preliminary };
  if (preliminary.status === "comparing") return { run, comparison, ...preliminary };
  // The counts and the promotion belong to the comparison that came with them.
  const known = loaded.comparison?.id === comparison.id ? loaded : {};
  const readCounts = () =>
    readOne<ReviewCounts>(service.database, comparisonReviewCountsSql("?"), [comparison.id]);
  const readPromotion = async () => {
    const project =
      loaded.project?.id === run.project_id
        ? loaded.project
        : await service.project(run.project_id);
    if (known.currentPromotion !== undefined) {
      return { project, currentPromotion: known.currentPromotion };
    }
    const promotion = project.promotion_id
      ? await statement(
          service.database,
          "SELECT 1 AS found FROM visonaut_promotions WHERE id = ? AND comparison_id = ? AND revoked = 0",
          [project.promotion_id, comparison.id],
        ).first()
      : null;
    return { project, currentPromotion: promotion !== null };
  };
  const [counts, { project, currentPromotion }] = await Promise.all([
    known.counts ?? readCounts(),
    readPromotion(),
  ]);
  return {
    run,
    comparison,
    ...reviewStatus({
      run,
      comparison,
      ...counts,
      baselineRevision: project.baseline_revision,
      currentPromotion,
    }),
  };
}

/**
 * The review status of the run of a comparison, in one round trip. The status
 * after a decision needs each of these rows, and separate reads are a chain of
 * six round trips.
 */
export async function readComparisonStatus(service: Service, comparisonId: string) {
  const [comparisonResult, runResult, projectResult, countsResult, promotionResult] =
    await service.database.batch([
      ...commandStateReads(service.database, comparisonId),
      statement(service.database, comparisonReviewCountsSql("?"), [comparisonId]),
      statement(
        service.database,
        `SELECT 1 AS found FROM visonaut_comparisons comparison
          JOIN visonaut_runs run ON run.id = comparison.run_id
          JOIN visonaut_projects project ON project.id = run.project_id
          JOIN visonaut_promotions promotion ON promotion.id = project.promotion_id
          WHERE comparison.id = ? AND promotion.comparison_id = comparison.id
            AND promotion.revoked = 0`,
        [comparisonId],
      ),
    ]);
  const comparison = firstRow<ComparisonRow>(comparisonResult);
  const run = firstRow<RunRow>(runResult);
  const project = firstRow<ProjectRow>(projectResult);
  const counts = firstRow<ReviewCounts>(countsResult);
  if (!comparison || !run || !project || !counts) {
    throw new IncompleteError("The requested record does not exist.");
  }
  const currentPromotion = Boolean(promotionResult?.results?.length);
  return readRunStatus(service, run.id, { run, comparison, project, counts, currentPromotion });
}

export async function prepareStatusIntent(
  service: Service,
  input: {
    runId: string;
    checkId: string;
    detailsUrl: string;
    maxAttempts: number;
    now: number;
  },
) {
  const run = await service.run(input.runId);
  const project = await service.project(run.project_id);
  const status = await service.status(run.id);
  if (status.status === "superseded") {
    throw new ConflictError("A superseded attempt cannot publish a check.");
  }
  const conclusion =
    status.status === "passed"
      ? "success"
      : status.status === "rejected" ||
          status.status === "failed" ||
          (status.status === "needs-review" && run.kind !== "merge_group")
        ? "failure"
        : "pending";
  const comparison = run.comparison_id ? await service.comparison(run.comparison_id) : null;
  await atomic(service.database, [
    projectGuard(service.database, project),
    assertion(
      service.database,
      `EXISTS(SELECT 1 FROM visonaut_runs run WHERE run.id=? AND run.revision=? AND ${statusRunEligibleSql})`,
      [run.id, run.revision],
    ),
    statement(
      service.database,
      "INSERT INTO visonaut_checks (id, project_id, external_run_id) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
      [input.checkId, project.id, run.external_run_id],
    ),
    assertion(
      service.database,
      "EXISTS (SELECT 1 FROM visonaut_checks WHERE id = ? AND project_id = ? AND external_run_id = ?)",
      [input.checkId, project.id, run.external_run_id],
    ),
    ...statusIntentStatements(service.database, {
      checkId: input.checkId,
      revision: project.revision,
      runId: run.id,
      attempt: run.attempt,
      comparisonRevision: comparison?.ordinal ?? 0,
      sourceRevision: project.revision,
      conclusion,
      // The accepted baseline run is closed and can publish a check. The text of
      // its check reads no counts, also when its run row has some.
      review: run.active ? status : { status: status.status, pending: 0, rejected: 0, approved: 0 },
      detailsUrl: input.detailsUrl,
      maxAttempts: input.maxAttempts,
      now: input.now,
    }),
    statement(
      service.database,
      "UPDATE visonaut_status_outbox SET delivered_at = ? WHERE run_id = ? AND run_revision <= ? AND delivered_at IS NULL",
      [input.now, run.id, run.revision],
    ),
  ]);
  return { revision: project.revision, conclusion };
}

export async function isStatusIntentCurrent(service: Service, intent: StatusDelivery) {
  const current = await statement(
    service.database,
    `SELECT 1 AS found FROM visonaut_runs run JOIN visonaut_projects project ON project.id = run.project_id LEFT JOIN visonaut_comparisons comparison ON comparison.id = run.comparison_id WHERE run.id = ? AND ${statusRunEligibleSql} AND run.attempt = ? AND project.revision = ? AND COALESCE(comparison.ordinal, 0) = ?`,
    [intent.run_id, intent.attempt, intent.source_revision, intent.comparison_revision],
  ).first();
  return current !== null;
}
