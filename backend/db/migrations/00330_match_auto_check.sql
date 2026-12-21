-- +goose Up
-- matching (1.249.0): the AI checks new profiles against the open jobs by
-- itself, and a newly opened (or changed) job's top possible candidates.
-- What it reads lands where the AI scope check's readings do (talent_search
-- rows tied to a job), so a manual and an automatic check are one thing.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- The company's choice (Settings › AI): on unless turned off, and the most
-- candidate and job pairs checked in a day. No row: on, 200 a day.
CREATE TABLE match_auto_setting (
  tenant_id   text PRIMARY KEY REFERENCES tenant (id),
  enabled     boolean NOT NULL DEFAULT true,
  daily_pairs integer NOT NULL DEFAULT 200 CHECK (daily_pairs BETWEEN 0 AND 5000),
  version     integer NOT NULL DEFAULT 1,
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE match_auto_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_auto_setting
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- Every candidate and job pair sent to the AI (automatically, or by a scope
-- check), with the versions of the job's text and the CV's text it read
-- (fingerprints only: never the texts), so the same pair is never checked
-- twice from the same texts. The automatic ones count towards the day's cap.
CREATE TABLE match_pair_check (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  job_id       text NOT NULL CHECK (length(job_id) <= 40),
  candidate_id text NOT NULL CHECK (length(candidate_id) <= 40),
  job_hash     text NOT NULL CHECK (length(job_hash) <= 64),
  cv_hash      text NOT NULL CHECK (length(cv_hash) <= 64),
  automatic    boolean NOT NULL,
  search_id    text NOT NULL CHECK (length(search_id) <= 40),
  checked_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, job_id, candidate_id, job_hash, cv_hash)
);
CREATE INDEX match_pair_check_day_idx ON match_pair_check (tenant_id, checked_at) WHERE automatic;

ALTER TABLE match_pair_check ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_pair_check
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- Candidates whose CV was just read (a new profile, or a new CV), waiting a
-- few minutes (their details and reading by meaning come first) to be
-- checked against the open jobs.
CREATE TABLE match_auto_profile (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  candidate_id text NOT NULL CHECK (length(candidate_id) <= 40),
  queued_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, candidate_id)
);

ALTER TABLE match_auto_profile ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_auto_profile
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- Which version of each job's text its top possible candidates were checked
-- for (or, for a job open before 1.249.0, noted without a check): a job is
-- checked again only once its text changes.
CREATE TABLE match_auto_job (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  job_id     text NOT NULL CHECK (length(job_id) <= 40),
  job_hash   text NOT NULL CHECK (length(job_hash) <= 64),
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, job_id)
);

ALTER TABLE match_auto_job ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_auto_job
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- The jobs open now are noted, not checked, until their text changes (the
-- hourly check notes their text's version the first time it sees them). A
-- job opened later is checked as soon as there is room (on, under the day's
-- cap and the month's AI limit).
INSERT INTO match_auto_job (tenant_id, job_id, job_hash)
SELECT tenant_id, id, 'before-1.249.0' FROM job_order WHERE status IN ('open', 'on_hold');

-- +goose Down
DROP TABLE IF EXISTS match_auto_job;
DROP TABLE IF EXISTS match_auto_profile;
DROP TABLE IF EXISTS match_pair_check;
DROP TABLE IF EXISTS match_auto_setting;
