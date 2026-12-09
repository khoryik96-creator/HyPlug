-- Leads, steps 3 and 5: internet search for job ads, and the AI's titles.
--
-- * lead_search_setting: how a company searches the internet (off, free, or
--   a search API: tavily, brave, serpapi, serper) and its monthly cap.
-- * lead_search_key: one API key per provider, sealed (AES-256-GCM with
--   HP_AI_KEYS_SECRET, platform/sealbox, as AI keys); only those who may
--   manage integrations see the rows (the hint), the worker opens them.
-- * lead_search_usage: internet searches made per month, counted one by one
--   in a short transaction of their own (a search over the cap is not made).
-- * lead_search: a search from Job leads (a job title or company, a place),
--   one going at a time per user, as Lead finder's runs.
-- * lead_web_result: what an internet search found, kept with its search or
--   its run; a result becomes a lead (origin web) only when picked. A run's
--   results are seen only by those who see the run (its candidate).
-- * lead_title_suggestion: the AI's related titles for a CV (Lead finder),
--   counted in the AI usage as lead_finder.
-- * lead_run: "running" (the search runs with no transaction open, so it shows
--   as running), the provider used, how many searches and what went wrong.
-- * job_lead.origin: web (picked from an internet search's results).

-- +goose Up
ALTER TABLE job_lead DROP CONSTRAINT job_lead_origin_check;
ALTER TABLE job_lead ADD CONSTRAINT job_lead_origin_check CHECK (origin IN ('feed', 'manual', 'linkedin', 'finder', 'web'));

ALTER TABLE lead_run DROP CONSTRAINT lead_run_status_check;
ALTER TABLE lead_run ADD CONSTRAINT lead_run_status_check CHECK (status IN ('queued', 'running', 'done', 'failed'));
ALTER TABLE lead_run ADD COLUMN provider text CHECK (provider IN ('tavily', 'brave', 'serpapi', 'serper')),
  ADD COLUMN warnings text[] NOT NULL DEFAULT '{}';
DROP INDEX lead_run_one_going_idx;
CREATE UNIQUE INDEX lead_run_one_going_idx ON lead_run (tenant_id, created_by) WHERE status IN ('queued', 'running');

CREATE TABLE lead_search_setting (
  tenant_id    text PRIMARY KEY REFERENCES tenant (id),
  provider     text NOT NULL DEFAULT 'off' CHECK (provider IN ('off', 'free', 'tavily', 'brave', 'serpapi', 'serper')),
  monthly_cap  integer NOT NULL DEFAULT 200 CHECK (monthly_cap BETWEEN 1 AND 100000),
  updated_by   text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lead_search_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_search_setting
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('integrations:manage'));

CREATE TABLE lead_search_key (
  tenant_id   text NOT NULL REFERENCES tenant (id),
  provider    text NOT NULL CHECK (provider IN ('tavily', 'brave', 'serpapi', 'serper')),
  sealed_key  text NOT NULL CHECK (sealed_key LIKE 'v1.%'),
  key_hint    text NOT NULL CHECK (length(key_hint) <= 8),
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, provider)
);
ALTER TABLE lead_search_key ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_search_key
  USING (tenant_id = app_current_tenant() AND app_has_permission('integrations:manage'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('integrations:manage'));

CREATE TABLE lead_search_usage (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  month      date NOT NULL CHECK (extract(day FROM month) = 1),
  used       integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (tenant_id, month)
);
ALTER TABLE lead_search_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_search_usage
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read'));

CREATE TABLE lead_search (
  id            text PRIMARY KEY DEFAULT new_id('lsch') CHECK (id ~ '^lsch_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  query         text NOT NULL CHECK (length(query) BETWEEN 1 AND 200),
  region        text CHECK (length(region) <= 60),
  provider      text CHECK (provider IN ('tavily', 'brave', 'serpapi', 'serper')),
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  warnings      text[] NOT NULL DEFAULT '{}',
  error         text CHECK (length(error) <= 500),
  search_calls  integer NOT NULL DEFAULT 0 CHECK (search_calls >= 0),
  found         integer NOT NULL DEFAULT 0 CHECK (found >= 0),
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX lead_search_one_going_idx ON lead_search (tenant_id, created_by) WHERE status IN ('queued', 'running');
CREATE INDEX lead_search_age_idx ON lead_search (tenant_id, created_at);
ALTER TABLE lead_search ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_search
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read'));

CREATE TABLE lead_web_result (
  id            text PRIMARY KEY DEFAULT new_id('lwr') CHECK (id ~ '^lwr_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  run_id        text,
  search_id     text,
  rank          integer NOT NULL CHECK (rank >= 0),
  url           text NOT NULL CHECK (length(url) <= 1000),
  url_key       text NOT NULL,
  title         text NOT NULL CHECK (length(title) <= 200),
  company_name  text NOT NULL CHECK (length(company_name) <= 200),
  location      text CHECK (length(location) <= 200),
  snippet       text CHECK (length(snippet) <= 700),
  posted_at     timestamptz,
  relevance     integer NOT NULL CHECK (relevance BETWEEN 0 AND 100),
  why           text[] NOT NULL DEFAULT '{}',
  lead_id       text REFERENCES job_lead (id) ON DELETE SET NULL,
  already_lead  boolean NOT NULL DEFAULT false,
  saved_at      timestamptz,
  saved_by      text,
  CHECK (num_nonnulls(run_id, search_id) = 1),
  FOREIGN KEY (tenant_id, run_id) REFERENCES lead_run (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, search_id) REFERENCES lead_search (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX lead_web_result_run_idx ON lead_web_result (run_id, rank) WHERE run_id IS NOT NULL;
CREATE INDEX lead_web_result_search_idx ON lead_web_result (search_id, rank) WHERE search_id IS NOT NULL;
ALTER TABLE lead_web_result ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_web_result
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read'));
-- A run's results only for those who see the run (lead_run's own policies:
-- candidates:read and the candidate).
CREATE POLICY run_scope ON lead_web_result AS RESTRICTIVE FOR SELECT
  USING (run_id IS NULL OR EXISTS (SELECT 1 FROM lead_run r WHERE r.id = lead_web_result.run_id));

CREATE TABLE lead_title_suggestion (
  id            text PRIMARY KEY DEFAULT new_id('lts') CHECK (id ~ '^lts_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  candidate_id  text NOT NULL,
  document_id   text NOT NULL,
  status        text NOT NULL DEFAULT 'asking' CHECK (status IN ('asking', 'done', 'failed')),
  titles        text[] NOT NULL DEFAULT '{}',
  keywords      text[] NOT NULL DEFAULT '{}',
  error         text CHECK (length(error) <= 500),
  model         text CHECK (length(model) <= 200),
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX lead_title_suggestion_age_idx ON lead_title_suggestion (tenant_id, created_at);
ALTER TABLE lead_title_suggestion ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_title_suggestion
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read') AND app_has_permission('candidates:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read') AND app_has_permission('candidates:read'));
CREATE POLICY candidate_scope ON lead_title_suggestion AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

-- AI usage: Lead finder's suggested titles (lead_finder).
ALTER TABLE ai_use DROP CONSTRAINT ai_use_feature_check;
ALTER TABLE ai_use ADD CONSTRAINT ai_use_feature_check CHECK (feature IN ('assistant', 'assistant_email', 'fit_score',
  'talent_search', 'cv_reading', 'cv_studio', 'jd_blind', 'jd_reading', 'industry_pick', 'interview_prep', 'provider_check',
  'call_notes', 'lead_finder'));

-- job_ai_inflight (00235) with Lead finder's titles too.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
DELETE FROM ai_use WHERE feature = 'lead_finder';
ALTER TABLE ai_use DROP CONSTRAINT ai_use_feature_check;
ALTER TABLE ai_use ADD CONSTRAINT ai_use_feature_check CHECK (feature IN ('assistant', 'assistant_email', 'fit_score',
  'talent_search', 'cv_reading', 'cv_studio', 'jd_blind', 'jd_reading', 'industry_pick', 'interview_prep', 'provider_check',
  'call_notes'));
DROP TABLE lead_title_suggestion;
DROP TABLE lead_web_result;
DROP TABLE lead_search;
DROP TABLE lead_search_usage;
DROP TABLE lead_search_key;
DROP TABLE lead_search_setting;
DROP INDEX lead_run_one_going_idx;
UPDATE lead_run SET status = 'queued' WHERE status = 'running';
CREATE UNIQUE INDEX lead_run_one_going_idx ON lead_run (tenant_id, created_by) WHERE status = 'queued';
ALTER TABLE lead_run DROP COLUMN warnings, DROP COLUMN provider;
ALTER TABLE lead_run DROP CONSTRAINT lead_run_status_check;
ALTER TABLE lead_run ADD CONSTRAINT lead_run_status_check CHECK (status IN ('queued', 'done', 'failed'));
UPDATE job_lead SET origin = 'manual' WHERE origin = 'web';
ALTER TABLE job_lead DROP CONSTRAINT job_lead_origin_check;
ALTER TABLE job_lead ADD CONSTRAINT job_lead_origin_check CHECK (origin IN ('feed', 'manual', 'linkedin', 'finder'));
