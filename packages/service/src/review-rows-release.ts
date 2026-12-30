import { assertion, atomic, statement } from "./database.ts";
import type { Database } from "./database.ts";
import { closedRunRetentionMs } from "./work.ts";

/**
 * A lineage that can get a new run. `main` always can. A pull request can
 * until its newest run closed with the pull request. A merge group has its own
 * commit, so its lineage ends with its run.
 */
const openLineageSql = `CASE run.kind
  WHEN 'main' THEN 1
  WHEN 'merge_group' THEN 0
  ELSE COALESCE((SELECT newest.closed_reason FROM visonaut_runs newest
    WHERE newest.project_id=run.project_id AND newest.lineage_key=run.lineage_key
    ORDER BY newest.created_at DESC,newest.id DESC LIMIT 1),'')!='pull-request-closed' END`;

// CROSS JOIN keeps the order of the tables, so each read starts at the run.
const runDecisionsSql = `visonaut_comparisons comparison
  CROSS JOIN visonaut_comparison_rows row ON row.comparison_id=comparison.id
  CROSS JOIN visonaut_decisions decision ON decision.row_id=row.id`;

const reservationsSql = `SELECT 1 FROM ${runDecisionsSql}
  CROSS JOIN visonaut_reservations reservation ON reservation.decision_id=decision.id
  WHERE comparison.run_id=run.id`;

/** A run of another lineage has this run as an ancestor, as `main` has after a merge. */
const passedOnSql = `EXISTS(SELECT 1 FROM visonaut_lineage lineage
  CROSS JOIN visonaut_runs target ON target.id=lineage.target_run_id
  WHERE lineage.source_run_id=run.id AND target.lineage_key!=run.lineage_key)`;

/**
 * An identity gets one automatic approval in a lineage and in the runs that
 * have this run as an ancestor. The identity history of `main` also stops a
 * second introduction, so after the end of the lineage only a removal needs
 * its reservation. The checks of the lineage are outside the reservations,
 * because each one can read many runs.
 */
const reservedSql = `((${openLineageSql} AND EXISTS(${reservationsSql}))
  OR (${passedOnSql} AND EXISTS(${reservationsSql} AND reservation.kind='removal')))`;

/** A copy in another run names its source with a foreign key. */
const copiedSql = `EXISTS(SELECT 1 FROM ${runDecisionsSql}
  CROSS JOIN visonaut_decisions copy ON copy.source_decision_id=decision.id
  CROSS JOIN visonaut_comparison_rows copy_row ON copy_row.id=copy.row_id
  CROSS JOIN visonaut_comparisons copy_comparison ON copy_comparison.id=copy_row.comparison_id
  WHERE comparison.run_id=run.id AND copy_comparison.run_id!=run.id)`;

/**
 * A Reject stops the copy of an approval of the same images (D-OPS-06). So it
 * stays while another run keeps such an approval and the lineage can get a new
 * run: without the Reject, that run would copy the approval, and no person
 * would see the change. The two runs can wait for each other, because the run
 * of the Reject can have other copies from the run of the approval. The end of
 * the lineage releases both.
 * https://github.com/ariakit/visonaut/issues/276#issuecomment-6209963921
 */
const rejectionInForceSql = `EXISTS(SELECT 1 FROM ${runDecisionsSql}
  CROSS JOIN visonaut_decisions approval
    ON json_extract(approval.tuple_json,'$.referenceDigest') IS json_extract(decision.tuple_json,'$.referenceDigest')
    AND json_extract(approval.tuple_json,'$.candidateDigest') IS json_extract(decision.tuple_json,'$.candidateDigest')
    AND approval.revoked=0 AND approval.verdict='approved'
  CROSS JOIN visonaut_comparison_rows approved_row ON approved_row.id=approval.row_id
  CROSS JOIN visonaut_comparisons approved_comparison ON approved_comparison.id=approved_row.comparison_id
  CROSS JOIN visonaut_runs approved_run ON approved_run.id=approved_comparison.run_id
  WHERE comparison.run_id=run.id AND row.decision_id=decision.id
    AND decision.verdict='rejected' AND decision.revoked=0
    AND approved_run.id!=run.id AND approved_run.review_rows_state IS NULL
    AND ${openLineageSql})`;

/**
 * A closed run whose references the retention steps released, and that is not
 * the baseline. Its page needs the stored counts and the capture list, so a
 * run without them keeps its rows.
 */
export const reviewRowsCandidateSql = `run.active=0 AND run.detail_archived=1 AND run.closed_at<=?
  AND run.review_pending IS NOT NULL AND run.review_rejected IS NOT NULL
  AND run.review_approved IS NOT NULL
  AND (run.inventory_key IS NOT NULL OR run.comparison_id IS NULL)
  AND EXISTS(SELECT 1 FROM work_retained_runs retained
    WHERE retained.id=run.id AND retained.references_released_at IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM visonaut_projects project
    JOIN visonaut_snapshots snapshot ON snapshot.id=project.snapshot_id
    WHERE snapshot.run_id=run.id)`;

/** No later run needs the rows of the run. */
const releasableSql = `EXISTS(SELECT 1 FROM visonaut_runs run
  WHERE run.id=? AND run.review_rows_state IS NULL AND ${reviewRowsCandidateSql}
    AND NOT EXISTS(SELECT 1 FROM work_retention_pins pin WHERE pin.run_id=run.id
      AND pin.reason IN ('manual','review','command','recovery','promotion'))
    AND NOT EXISTS(SELECT 1 FROM visonaut_comparisons comparison
      WHERE comparison.run_id=run.id AND comparison.purpose='historical'
        AND comparison.state='comparing')
    AND NOT ${copiedSql} AND NOT ${reservedSql} AND NOT ${rejectionInForceSql})`;

interface ReleaseReviewRowsParams {
  runId: string;
  now: number;
  /** The most comparison rows that one call deletes. */
  limit: number;
}

/**
 * Delete one part of the comparison rows and the decisions of a closed run
 * that nothing needs. The first part marks the run, so that no new run copies
 * a decision of it and its page stops reading the rows. It throws a
 * `ConflictError` for a run that something still needs.
 */
export async function releaseReviewRows(
  database: Database,
  { runId, now, limit }: ReleaseReviewRowsParams,
) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("Invalid review row limit");
  }
  const run = await statement(database, "SELECT review_rows_state FROM visonaut_runs WHERE id=?", [
    runId,
  ]).first<{ review_rows_state: string | null }>();
  if (!run) throw new Error("Unknown run");
  if (run.review_rows_state === "deleted") return { deleted: 0, complete: true };
  const found = await statement(
    database,
    `SELECT row.id FROM visonaut_comparisons comparison
      CROSS JOIN visonaut_comparison_rows row ON row.comparison_id=comparison.id
      WHERE comparison.run_id=? LIMIT ?`,
    [runId, limit + 1],
  ).all<{ id: string }>();
  const ids = (found.results ?? []).map((row) => row.id);
  const complete = ids.length <= limit;
  const part = JSON.stringify(ids.slice(0, limit));
  const decisions =
    "SELECT decision.id FROM json_each(?) part CROSS JOIN visonaut_decisions decision ON decision.row_id=part.value";
  const deletions = [
    statement(database, `DELETE FROM visonaut_reservations WHERE decision_id IN (${decisions})`, [
      part,
    ]),
    statement(
      database,
      `DELETE FROM visonaut_decision_replacements WHERE source_decision_id IN (${decisions})
        OR replacement_decision_id IN (${decisions})`,
      [part, part],
    ),
    // Only another comparison of this run can still name these decisions, and
    // its rows can be in a later part.
    statement(
      database,
      `UPDATE visonaut_decisions SET source_decision_id=NULL
        WHERE source_decision_id IN (${decisions})
        AND (SELECT comparison.run_id FROM visonaut_comparison_rows row
          JOIN visonaut_comparisons comparison ON comparison.id=row.comparison_id
          WHERE row.id=visonaut_decisions.row_id)=?`,
      [part, runId],
    ),
    statement(
      database,
      "DELETE FROM visonaut_decisions WHERE row_id IN (SELECT value FROM json_each(?))",
      [part],
    ),
    statement(
      database,
      "DELETE FROM visonaut_comparison_rows WHERE id IN (SELECT value FROM json_each(?))",
      [part],
    ),
  ];
  await atomic(database, [
    run.review_rows_state === null
      ? assertion(database, releasableSql, [runId, now - closedRunRetentionMs])
      : assertion(
          database,
          "EXISTS(SELECT 1 FROM visonaut_runs WHERE id=? AND review_rows_state='deleting')",
          [runId],
        ),
    statement(
      database,
      "UPDATE visonaut_runs SET review_rows_state=?1 WHERE id=?2 AND review_rows_state IS NOT ?1",
      [complete ? "deleted" : "deleting", runId],
    ),
    ...(ids.length ? deletions : []),
  ]);
  return { deleted: Math.min(ids.length, limit), complete };
}
