-- +goose Up
-- LinkedIn early warning (1.207.0). A failed companion read sends a private
-- sample of the page (its elements and LinkedIn's own words, every other word
-- as its shape: never a name, title, message or link to someone; checked again
-- by the server before it is kept): the newest per read and companion version,
-- kept 30 days. An owner or admin may have the agency's AI suggest new
-- selectors for the places the sample shows are gone (companion_fix, checked
-- against the sample); applied, each place's selectors are served to the
-- agency's companions over the server's file (companion_page_override) until
-- undone. Only owners and admins (companion.actions:manage) write those.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE companion_page_sample (
  tenant_id         text NOT NULL REFERENCES tenant (id),
  read              text NOT NULL CHECK (read ~ '^[a-z][a-z_]{1,39}$'),
  companion_version text NOT NULL CHECK (companion_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$'),
  -- [{"tag", "depth", "attrs", "text"}, ...]: at most 1500 elements, 80 KB as the companion sends it.
  nodes             jsonb NOT NULL CHECK (jsonb_typeof(nodes) = 'array' AND jsonb_array_length(nodes) BETWEEN 1 AND 1500),
  keys              text[] NOT NULL DEFAULT '{}' CHECK (cardinality(keys) <= 60),
  cut               boolean NOT NULL DEFAULT false,
  kept_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, read, companion_version)
);
CREATE INDEX companion_page_sample_kept_idx ON companion_page_sample (kept_at);

CREATE TABLE companion_fix (
  id                text PRIMARY KEY DEFAULT new_id('cfx') CHECK (id ~ '^cfx_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id         text NOT NULL REFERENCES tenant (id),
  read              text NOT NULL CHECK (read ~ '^[a-z][a-z_]{1,39}$'),
  companion_version text NOT NULL CHECK (companion_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$'),
  status            text NOT NULL DEFAULT 'suggesting'
                    CHECK (status IN ('suggesting', 'ready', 'no_fix', 'failed', 'applied', 'dismissed', 'undone')),
  reason            text CHECK (reason IS NULL OR length(reason) <= 500),
  -- [{"key", "before": [...], "after": [...], "foundBefore", "foundAfter"}, ...] once suggested.
  changes           jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(changes) = 'array' AND jsonb_array_length(changes) <= 60),
  model             text CHECK (model IS NULL OR length(model) <= 200),
  asked_by          text NOT NULL,
  asked_at          timestamptz NOT NULL DEFAULT now(),
  decided_by        text,
  decided_at        timestamptz
);
CREATE INDEX companion_fix_read_idx ON companion_fix (tenant_id, read, companion_version, asked_at DESC);
-- One being suggested at a time per read and version.
CREATE UNIQUE INDEX companion_fix_one_suggesting_idx ON companion_fix (tenant_id, read, companion_version) WHERE status = 'suggesting';

CREATE TABLE companion_page_override (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  key        text NOT NULL CHECK (key ~ '^[a-z][A-Za-z0-9.]{0,63}$'),
  selectors  text[] NOT NULL CHECK (cardinality(selectors) BETWEEN 1 AND 12),
  fix_id     text NOT NULL REFERENCES companion_fix (id),
  applied_by text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);
CREATE INDEX companion_page_override_fix_idx ON companion_page_override (fix_id);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE companion_page_sample ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_page_sample
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
ALTER TABLE companion_fix ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_fix
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY fix_manage_insert ON companion_fix AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_permission('companion.actions:manage'));
ALTER TABLE companion_page_override ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_page_override
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
-- Every companion reads them (its page locations); only owners and admins change them.
CREATE POLICY override_manage_insert ON companion_page_override AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_permission('companion.actions:manage'));
CREATE POLICY override_manage_update ON companion_page_override AS RESTRICTIVE FOR UPDATE
  USING (app_has_permission('companion.actions:manage')) WITH CHECK (app_has_permission('companion.actions:manage'));
CREATE POLICY override_manage_delete ON companion_page_override AS RESTRICTIVE FOR DELETE
  USING (app_has_permission('companion.actions:manage'));

-- The worker's upkeep (00295) forgets page samples over 30 days old too, and
-- fixes over 30 days old that are not applied.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION companion_forget_old_reads()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM companion_read WHERE day < current_date - 30 RETURNING 1),
  samples AS (DELETE FROM companion_page_sample WHERE kept_at < now() - interval '30 days' RETURNING 1),
  fixes AS (DELETE FROM companion_fix f WHERE f.asked_at < now() - interval '30 days' AND f.status <> 'applied'
              AND NOT EXISTS (SELECT 1 FROM companion_page_override o WHERE o.fix_id = f.id) RETURNING 1)
  SELECT ((SELECT count(*) FROM gone) + (SELECT count(*) FROM samples) + (SELECT count(*) FROM fixes))::integer
$$;
-- +goose StatementEnd

-- AI usage: a suggested LinkedIn fix (linkedin_fix).
ALTER TABLE ai_use DROP CONSTRAINT ai_use_feature_check;
ALTER TABLE ai_use ADD CONSTRAINT ai_use_feature_check CHECK (feature IN ('assistant', 'assistant_email', 'fit_score',
  'talent_search', 'cv_reading', 'cv_studio', 'jd_blind', 'jd_reading', 'industry_pick', 'interview_prep', 'provider_check',
  'call_notes', 'lead_finder', 'linkedin_fix'));

-- A suggested fix holds part of the AI limits while it waits, as other AI
-- work does (job_ai_inflight, as 00312 left it, with companion.suggest_fix
-- and its result).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed', 'jobadder.cv_read_done') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed', 'jobadder.cv_read_done') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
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
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed', 'jobadder.cv_read_done') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed', 'jobadder.cv_read_done') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
$$;
-- +goose StatementEnd
DELETE FROM ai_use WHERE feature = 'linkedin_fix';
ALTER TABLE ai_use DROP CONSTRAINT ai_use_feature_check;
ALTER TABLE ai_use ADD CONSTRAINT ai_use_feature_check CHECK (feature IN ('assistant', 'assistant_email', 'fit_score',
  'talent_search', 'cv_reading', 'cv_studio', 'jd_blind', 'jd_reading', 'industry_pick', 'interview_prep', 'provider_check',
  'call_notes', 'lead_finder'));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION companion_forget_old_reads()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM companion_read WHERE day < current_date - 30 RETURNING 1)
  SELECT count(*)::integer FROM gone
$$;
-- +goose StatementEnd
DROP TABLE IF EXISTS companion_page_override;
DROP TABLE IF EXISTS companion_fix;
DROP TABLE IF EXISTS companion_page_sample;
