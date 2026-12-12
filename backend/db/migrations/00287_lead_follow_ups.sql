-- leads module (1.180.0): follow-ups that run themselves. contacted_at: when
-- the lead was last marked contacted (a follow-up is then set four days on,
-- unless one was chosen); nudges: the follow-ups sent since (at most three are
-- set); nudged_at: when the last was sent.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE job_lead
  ADD COLUMN contacted_at timestamptz,
  ADD COLUMN nudges smallint NOT NULL DEFAULT 0 CHECK (nudges BETWEEN 0 AND 100),
  ADD COLUMN nudged_at timestamptz;
-- The follow-ups due: open leads being followed up, by date.
CREATE INDEX job_lead_follow_up_idx ON job_lead (tenant_id, follow_up_on)
  WHERE status IN ('contacted', 'follow_up') AND closed_at IS NULL AND follow_up_on IS NOT NULL;

-- +goose Down
DROP INDEX job_lead_follow_up_idx;
ALTER TABLE job_lead DROP COLUMN nudged_at, DROP COLUMN nudges, DROP COLUMN contacted_at;
