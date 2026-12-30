-- The deletion of a decision makes SQLite look for the rows that point at it.
-- These two foreign keys had no index, so each deletion read both tables.
CREATE INDEX visonaut_decisions_source ON visonaut_decisions(source_decision_id)
WHERE source_decision_id IS NOT NULL;
CREATE INDEX visonaut_reservations_decision ON visonaut_reservations(decision_id);
-- NULL while D1 keeps the comparison rows and the decisions of the run, then
-- 'deleting', and then 'deleted'. Old rows keep NULL.
ALTER TABLE visonaut_runs ADD COLUMN review_rows_state TEXT;
