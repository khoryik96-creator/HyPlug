-- company_terms_reading: Bola reads a client's terms of business (1.270.0). A
-- recruiter drops the signed terms on the client's Documents or on Bola (or
-- pastes them); the AI reads the rates, guarantee, payment terms, signing
-- date and conditions, and the result waits here for the recruiter, who
-- reviews it in the Terms form and saves it there (nothing here is ever saved
-- to the terms by itself). result: the rates and what else was read, with
-- what to check; the text itself is never kept (storage_key: the text or file
-- to read, deleted once read). Each reading is its asker's own: the database
-- shows it to no one else in the agency (and to the workers, which save the
-- result), as company_benefit_reading (00329).
-- job_ai_inflight: the reading holds part of the AI allowance while it waits,
-- as other AI work does (00329's, with company.read_terms and its result).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE company_terms_reading (
  id            text PRIMARY KEY DEFAULT new_id('trd') CHECK (id ~ '^trd_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL,
  company_id    text NOT NULL,
  asked_by      text NOT NULL DEFAULT app_current_user(),
  source        text NOT NULL CHECK (source IN ('text', 'file')),
  file_name     text CHECK (length(file_name) BETWEEN 1 AND 255),
  storage_key   text,
  status        text NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'done', 'failed')),
  result        jsonb,
  error         text CHECK (length(error) <= 1000),
  model         text CHECK (length(model) <= 200),
  input_tokens  integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  read_at       timestamptz,
  FOREIGN KEY (tenant_id, company_id) REFERENCES company (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX company_terms_reading_asker_idx ON company_terms_reading (tenant_id, asked_by, created_at);

ALTER TABLE company_terms_reading ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON company_terms_reading
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY own_reading ON company_terms_reading AS RESTRICTIVE
  USING (asked_by = app_current_user() OR app_current_user() = 'system')
  WITH CHECK (asked_by = app_current_user() OR app_current_user() = 'system');

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix', 'company.read_benefits', 'company.read_terms'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested', 'company.benefits_read', 'company.terms_read'))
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
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix', 'company.read_benefits', 'company.read_terms'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested', 'company.benefits_read', 'company.terms_read'))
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
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix', 'company.read_benefits'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested', 'company.benefits_read'))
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
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write', 'companion.suggest_fix', 'company.read_benefits'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv', 'jobadder.cv_read') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written', 'companion.fix_suggested', 'company.benefits_read'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed', 'jobadder.cv_read_done') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
$$;
-- +goose StatementEnd

DROP TABLE IF EXISTS company_terms_reading;
