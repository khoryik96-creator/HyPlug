-- jobadder module (1.206.0): the archive's résumés read before anyone is
-- brought in. Each archive person's newest résumé is read with HyPlug's CV
-- reader (the rules first, the AI only where a CV's reading would use it,
-- through the company's provider and allowance; salary never goes to it),
-- and what it read is kept beside them (jobadder_cv_reading: the text, the
-- details grounded in it). Each field is then set beside JobAdder's and
-- sorted (jobadder_cv_fix): fixed from the CV (a junk, half or badly typed
-- name, a title, employer or location the CV is newer about, an empty
-- email or phone), or flagged (names that do not match at all: often the
-- wrong CV attached in JobAdder), each accepted or skipped by an owner or
-- admin. Bring into HyPlug then uses the accepted values; JobAdder's own
-- stay on the archive row as written, and search finds the person by
-- either name. Nobody becomes a candidate by this.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE jobadder_cv_reading (
  person_id     text PRIMARY KEY,
  tenant_id     text NOT NULL REFERENCES tenant (id),
  file_id       text NOT NULL REFERENCES jobadder_file (id) ON DELETE CASCADE,  -- the résumé read: their newest
  status        text NOT NULL CHECK (status IN ('extracting', 'reading', 'read', 'failed')),
  run_key       text NOT NULL CHECK (length(run_key) BETWEEN 1 AND 200),        -- this reading's: a late result of an earlier one is not saved
  text          text,                                                            -- its text, as read
  text_sha256   text CHECK (text_sha256 ~ '^[0-9a-f]{64}$'),
  profile       jsonb CHECK (profile IS NULL OR jsonb_typeof(profile) = 'object'),  -- only values quoted in the text
  reader        text CHECK (length(reader) BETWEEN 1 AND 100),
  -- The AI's answers for this text: read again, a question asked word for word again costs nothing.
  ai_answers    jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ai_answers) = 'array'),
  error         text CHECK (length(error) <= 300),
  requested_by  text,
  queued_at     timestamptz NOT NULL DEFAULT now(),
  read_at       timestamptz,
  FOREIGN KEY (tenant_id, person_id) REFERENCES jobadder_person (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX jobadder_cv_reading_status_idx ON jobadder_cv_reading (tenant_id, status);
CREATE INDEX jobadder_cv_reading_file_idx ON jobadder_cv_reading (file_id);

CREATE TABLE jobadder_cv_fix (
  tenant_id       text NOT NULL REFERENCES tenant (id),
  person_id       text NOT NULL,
  field           text NOT NULL CHECK (field IN ('name', 'title', 'employer', 'location', 'email', 'phone')),
  kind            text NOT NULL CHECK (kind IN ('fix', 'conflict')),
  reason          text NOT NULL CHECK (reason IN ('empty', 'junk', 'fuller', 'style', 'newer', 'mismatch')),
  jobadder_value  text CHECK (length(jobadder_value) <= 300),
  cv_value        text NOT NULL CHECK (length(cv_value) BETWEEN 1 AND 300),
  state           text NOT NULL CHECK (state IN ('accepted', 'pending', 'skipped')),
  decided_by      text,  -- who accepted or skipped it (NULL: as sorted)
  decided_at      timestamptz,
  -- The CV's value as search compares it: an accepted name is found too.
  cv_key          text GENERATED ALWAYS AS (app_normalize_text(cv_value)) STORED,
  PRIMARY KEY (tenant_id, person_id, field),
  FOREIGN KEY (tenant_id, person_id) REFERENCES jobadder_person (tenant_id, id) ON DELETE CASCADE,
  CHECK ((decided_by IS NULL) = (decided_at IS NULL)),
  CHECK (kind = 'fix' OR state <> 'accepted' OR decided_by IS NOT NULL)  -- a conflict is accepted only by a person
);
CREATE INDEX jobadder_cv_fix_group_idx ON jobadder_cv_fix (tenant_id, field, kind, state, person_id);
CREATE INDEX jobadder_cv_fix_name_trgm_idx ON jobadder_cv_fix USING gin (cv_key gin_trgm_ops) WHERE field = 'name' AND state = 'accepted';

-- Row-level security, as the archive's: only roles that see every
-- candidate see either; the reading (a CV's text and details) also needs
-- documents:read, as the archive's files do. The AI worker's role has no
-- grant on them.
ALTER TABLE jobadder_cv_reading ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_cv_reading
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY files_read ON jobadder_cv_reading AS RESTRICTIVE FOR SELECT
  USING (app_has_permission('documents:read') AND app_scope_all());

ALTER TABLE jobadder_cv_fix ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_cv_fix
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY archive_scope ON jobadder_cv_fix AS RESTRICTIVE FOR SELECT USING (app_scope_all());

-- Reading an archive résumé with the AI holds part of the company's AI
-- allowance while it waits, as a CV's reading does (job_ai_inflight, as
-- 00310 left it, with jobadder.cv_read and its result).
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

-- +goose Down
DROP TABLE IF EXISTS jobadder_cv_fix;
DROP TABLE IF EXISTS jobadder_cv_reading;
-- As 00310 left them.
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
