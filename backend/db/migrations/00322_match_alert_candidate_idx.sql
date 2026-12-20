-- +goose Up
-- matching (1.225.0): Bola matches a candidate dropped on it to the
-- recruiter's open jobs, and the jobs the hourly check noted them for come
-- first: match_alert is looked up by candidate too, not only by job. The
-- table already has row-level security (00317); no data changes.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE INDEX match_alert_candidate_idx ON match_alert (tenant_id, candidate_id);

-- +goose Down
DROP INDEX IF EXISTS match_alert_candidate_idx;
