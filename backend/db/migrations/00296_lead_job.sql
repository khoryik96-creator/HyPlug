-- leads module: the job a lead became (1.188.0). "Create job from this lead"
-- adds the job, links it here and marks the lead as became a client. The job
-- is checked by the service through the jobs module, as the lead's company is
-- (no foreign key): a job deleted since is left out of the lead.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE job_lead ADD COLUMN job_id text CHECK (job_id ~ '^jo_[0-9a-hjkmnp-tv-z]{26}$');

-- +goose Down
ALTER TABLE job_lead DROP COLUMN IF EXISTS job_id;
