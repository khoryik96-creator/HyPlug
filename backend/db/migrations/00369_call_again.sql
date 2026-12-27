-- +goose Up
-- matching (1.278.0): people already in HyPlug who fit a job and may be
-- ready to move. The hourly check (00317) notes who was there all along
-- with no alert; those of them worth a call again (2 years or more in the
-- same role, or looking out, and nobody in touch for 6 months) are marked
-- here once each, and the job owner's Today list shows them for 14 days.
-- The table already has row-level security (00317); no data changes.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE match_alert ADD COLUMN again_at timestamptz;
CREATE INDEX match_alert_again_idx ON match_alert (tenant_id, job_id, again_at) WHERE again_at IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS match_alert_again_idx;
ALTER TABLE match_alert DROP COLUMN IF EXISTS again_at;
