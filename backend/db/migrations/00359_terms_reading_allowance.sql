-- A client's terms being read (company.read_terms and its result, 1.270.0)
-- hold part of the AI allowance while they wait, as other AI work does.
-- job_ai_inflight is 00329's with the two kinds, and job_paid_ai_idx (00351)
-- is its condition word for word: both change together, else the function
-- counts right but reads every waiting job again.
-- Apart from 00358, so that nothing holds the queue and the companies at once.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- The queue stands still for the moment the index takes; the strongest lock first (as 00351).
LOCK TABLE job IN ACCESS EXCLUSIVE MODE;
DROP INDEX job_paid_ai_idx;
CREATE INDEX job_paid_ai_idx ON job (tenant_id, kind) WHERE status IN ('pending', 'running')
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
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'));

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
LOCK TABLE job IN ACCESS EXCLUSIVE MODE;
DROP INDEX job_paid_ai_idx;
CREATE INDEX job_paid_ai_idx ON job (tenant_id, kind) WHERE status IN ('pending', 'running')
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
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'));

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
