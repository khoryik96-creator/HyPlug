-- +goose Up
-- matching (1.64.0): possible candidates, layout B.
--
-- The AI scope check of a job's possible candidates runs as AI candidate
-- searches (talent_search, 20 candidates each) tied to the job: job_id says
-- which job's check a search belongs to (none: someone's own AI search).
ALTER TABLE talent_search ADD COLUMN job_id text CHECK (length(job_id) <= 40);
CREATE INDEX talent_search_job_idx ON talent_search (tenant_id, job_id, created_at) WHERE job_id IS NOT NULL;

-- Someone a recruiter marked "not for this job": left out of the job's
-- possible candidates (and its scope checks) until undone.
CREATE TABLE job_dismissal (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  job_id       text NOT NULL CHECK (length(job_id) <= 40),
  candidate_id text NOT NULL CHECK (length(candidate_id) <= 40),
  reason       text CHECK (length(reason) <= 300),
  dismissed_by text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, job_id, candidate_id)
);

ALTER TABLE job_dismissal ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON job_dismissal
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE IF EXISTS job_dismissal;
DROP INDEX IF EXISTS talent_search_job_idx;
ALTER TABLE talent_search DROP COLUMN IF EXISTS job_id;
