-- +goose Up
-- A full call's summary (1.202.0): short points under fixed headings
-- (situation, what they want, notice and availability, concerns, next
-- steps), written by the company's AI from the whole call as recorded (a
-- note of kind transcript), salary, money and amounts taken out first. One
-- per full call, kept beside it and gone with it. It is no more visible than
-- its note: a full call is sensitive and needs the salary permission too, so
-- whoever may not read the note may not read, write or change its summary
-- either, enforced here (note_visible), not only by the screens.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE call_summary (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  note_id    text PRIMARY KEY REFERENCES note (id) ON DELETE CASCADE,
  -- Which time it was asked for: an older run's answer is not kept.
  run        integer NOT NULL DEFAULT 1 CHECK (run >= 1),
  status     text NOT NULL CHECK (status IN ('writing', 'done', 'failed')),
  -- [{"heading": "situation", "points": ["…"]}, …] once done.
  sections   jsonb CHECK (sections IS NULL OR jsonb_typeof(sections) = 'array'),
  error      text CHECK (error IS NULL OR length(error) <= 500),
  model      text CHECK (model IS NULL OR length(model) <= 200),
  asked_by   text NOT NULL,
  asked_at   timestamptz NOT NULL DEFAULT now(),
  written_at timestamptz
);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE call_summary ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON call_summary
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON call_summary AS RESTRICTIVE
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id))
  WITH CHECK (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));

-- Its AI job and result hold part of the AI limits while they wait, as other
-- AI work does (job_ai_inflight, 00274; as 00305 left it, with these two).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry', 'dictation.sort',
      'talent.write_search', 'lead_titles.suggest', 'call_summary.write'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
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
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested', 'call_summary.written'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
$$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE IF EXISTS call_summary;
-- As 00305 left them.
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
      'talent.write_search', 'lead_titles.suggest'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried', 'dictation.sorted',
      'talent.search_written', 'lead_titles.suggested'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
  AND NOT (kind IN ('dictation.sort', 'dictation.sorted') AND coalesce(payload->>'rough', '') = 'true'
           AND coalesce(payload->>'inputTokens', '0') IN ('0', 'null') AND coalesce(payload->>'outputTokens', '0') IN ('0', 'null'))
$$;
-- +goose StatementEnd

