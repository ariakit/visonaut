-- The runs that can give an uploaded image to a new run, in the order of their
-- creation. The reuse of an upload reads the newest runs first and stops early.
CREATE INDEX ingest_staged_runs_reuse ON ingest_staged_runs(repository_id, created_at, id)
WHERE retention_state = 'live' AND submitted_at IS NOT NULL;
