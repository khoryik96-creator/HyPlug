-- Lead finder: job ads that suit a candidate, found from one of their CVs.
--
-- * lead_run: one search, for one candidate, from one of their CVs (never the
--   CV's text: only what was asked, and the role and titles worked out).
--   One run at a time per user (the partial unique index).
-- * job_lead_match: a run's results. Each is one of the company's own leads;
--   it stays with the run until a recruiter saves it for the candidate
--   (saved_at), and the lead is then "found for" them. Ignored results are
--   left out of later runs for the same candidate.
--
-- Both say which candidate they are about, so the database shows them only
-- to those who may see that candidate (and see candidates and leads at all).

-- +goose Up
CREATE TABLE lead_run (
  id            text PRIMARY KEY DEFAULT new_id('lrun') CHECK (id ~ '^lrun_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  candidate_id  text NOT NULL,
  document_id   text NOT NULL,
  input         jsonb NOT NULL,
  role          text CHECK (length(role) <= 200),
  titles        text[] NOT NULL DEFAULT '{}',
  warning       text CHECK (length(warning) <= 500),
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  error         text CHECK (length(error) <= 500),
  looked        integer NOT NULL DEFAULT 0 CHECK (looked >= 0),
  found         integer NOT NULL DEFAULT 0 CHECK (found >= 0),
  search_calls  integer NOT NULL DEFAULT 0 CHECK (search_calls >= 0), -- paid internet searches (none yet)
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX lead_run_candidate_idx ON lead_run (tenant_id, candidate_id, id DESC);
CREATE INDEX lead_run_list_idx ON lead_run (tenant_id, id DESC);
CREATE UNIQUE INDEX lead_run_one_going_idx ON lead_run (tenant_id, created_by) WHERE status IN ('queued', 'running');

CREATE TABLE job_lead_match (
  tenant_id     text NOT NULL REFERENCES tenant (id),
  run_id        text NOT NULL,
  lead_id       text NOT NULL REFERENCES job_lead (id) ON DELETE CASCADE,
  candidate_id  text NOT NULL,
  rank          integer NOT NULL CHECK (rank >= 0),
  relevance     integer NOT NULL CHECK (relevance BETWEEN 0 AND 100),
  why           text[] NOT NULL DEFAULT '{}',
  saved_at      timestamptz,
  saved_by      text,
  ignored_at    timestamptz,
  PRIMARY KEY (run_id, lead_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES lead_run (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX job_lead_match_saved_idx ON job_lead_match (tenant_id, lead_id) WHERE saved_at IS NOT NULL;
CREATE INDEX job_lead_match_candidate_idx ON job_lead_match (tenant_id, candidate_id) WHERE ignored_at IS NOT NULL;

ALTER TABLE lead_run ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_run
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read') AND app_has_permission('candidates:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read') AND app_has_permission('candidates:read'));
CREATE POLICY candidate_scope ON lead_run AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

ALTER TABLE job_lead_match ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON job_lead_match
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read') AND app_has_permission('candidates:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read') AND app_has_permission('candidates:read'));
CREATE POLICY candidate_scope ON job_lead_match AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

-- +goose Down
DROP TABLE job_lead_match;
DROP TABLE lead_run;
