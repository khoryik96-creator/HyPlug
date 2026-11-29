-- +goose Up
-- dictations (1.65.0): a dictated call's notes sorted into their sections by
-- the AI, counted in the AI usage as call_notes.
--
-- The notes reach the AI with every number replaced by a placeholder; the
-- numbers stay here (amounts) and are put back when the answer comes. Kept
-- only for the person who asked, and deleted after an hour, like dictations.
CREATE TABLE dictation_sort (
  id            text PRIMARY KEY DEFAULT new_id('dso') CHECK (id ~ '^dso_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  created_by    text NOT NULL,
  status        text NOT NULL DEFAULT 'sorting' CHECK (status IN ('sorting', 'done', 'failed')),
  sections      jsonb NOT NULL CHECK (jsonb_typeof(sections) = 'array'),
  amounts       text[] NOT NULL DEFAULT '{}' CHECK (cardinality(amounts) <= 500),
  result        jsonb CHECK (result IS NULL OR jsonb_typeof(result) = 'object'),
  error         text CHECK (length(error) <= 500),
  input_tokens  integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
CREATE INDEX dictation_sort_age_idx ON dictation_sort (tenant_id, created_at);
ALTER TABLE dictation_sort ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON dictation_sort
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE ai_use DROP CONSTRAINT ai_use_feature_check;
ALTER TABLE ai_use ADD CONSTRAINT ai_use_feature_check CHECK (feature IN ('assistant', 'assistant_email', 'fit_score',
  'talent_search', 'cv_reading', 'cv_studio', 'jd_blind', 'jd_reading', 'industry_pick', 'interview_prep', 'provider_check',
  'call_notes'));

-- job_ai_inflight (00220) with sorting call notes too.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
-- job_ai_inflight() (00151), every feature's work in progress, with sorting call notes too.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight()
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
DELETE FROM ai_use WHERE feature = 'call_notes';
ALTER TABLE ai_use DROP CONSTRAINT ai_use_feature_check;
ALTER TABLE ai_use ADD CONSTRAINT ai_use_feature_check CHECK (feature IN ('assistant', 'assistant_email', 'fit_score',
  'talent_search', 'cv_reading', 'cv_studio', 'jd_blind', 'jd_reading', 'industry_pick', 'interview_prep', 'provider_check'));
DROP TABLE IF EXISTS dictation_sort;
