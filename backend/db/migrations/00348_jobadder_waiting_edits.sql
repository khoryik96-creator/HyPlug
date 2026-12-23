-- jobadder module: the Waiting list's edits and what is left out of Make live.
--
-- set_aside_at, set_aside_by, set_aside_change: a waiting record someone left
--   out of Make live, when and who, and the change it was part of (for Undo).
--   Why it waits (left_out: held, triaged) stays as it was, so taking these
--   away puts it back as it was. One left out is never live (a CHECK). A
--   newer export leaves it left out; clearing the archive clears it.
--   Columns, not a table of their own: the list, its counts and the release
--   ask it of every record, and a join of 80,000 was planned badly just after
--   80,000 were left out (no statistics yet).
-- edits: what someone changed of what Make live writes, by field, as
--   {"email": {"value": "..." or null}, "company": {"value": its name,
--   "id": its JobAdder id, or its HyPlug id}}, never of JobAdder's own record.
-- edited_record: the record with them put in (NULL: none), worked out again
--   by the server whenever the record or the edits change. What is read of a
--   record is coalesce(edited_record, record); its keys (00340) are read from
--   that too.
-- edit_version: how often it was edited (also when put back as it was).
-- scored_as: with an edit that a contact's score reads (name, email,
--   company), the checksum of what is to be scored, in record_sha256's place.
-- jobadder_record_edited_idx: the edited ones, few of many (a company or
--   contact merged in HyPlug: those someone put on it follow it).
--
-- Safe on a full table: the columns are added at once (no rewrite), and no
-- record is written again: none is edited yet, so their keys stand.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_record
  ADD COLUMN set_aside_at     timestamptz,
  ADD COLUMN set_aside_by     text,
  ADD COLUMN set_aside_change text,
  ADD COLUMN edits            text,
  ADD COLUMN edited_record    text,
  ADD COLUMN edit_version     integer NOT NULL DEFAULT 0,
  ADD COLUMN edited_by        text,
  ADD COLUMN edited_at        timestamptz,
  ADD COLUMN scored_as        text;
ALTER TABLE jobadder_record
  ADD CONSTRAINT jobadder_record_set_aside_check CHECK (num_nulls(set_aside_at, set_aside_by, set_aside_change) IN (0, 3)
    AND (set_aside_at IS NULL OR (target_id IS NULL AND left_out IS NOT NULL AND left_out IN ('held', 'triaged')))),
  ADD CONSTRAINT jobadder_record_set_aside_change_check CHECK (set_aside_change ~ '^jlo_[0-9a-hjkmnp-tv-z]{26}$'),
  ADD CONSTRAINT jobadder_record_edits_check CHECK ((edits IS NULL) = (edited_record IS NULL)),
  ADD CONSTRAINT jobadder_record_scored_as_check CHECK (scored_as ~ '^[0-9a-f]{64}$');
CREATE INDEX jobadder_record_edited_idx ON jobadder_record (tenant_id) WHERE edits IS NOT NULL;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_jobadder_record_keys() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  j jsonb := '{}';
  c jsonb;
BEGIN
  IF pg_input_is_valid(coalesce(NEW.edited_record, NEW.record), 'jsonb') THEN
    j := coalesce(NEW.edited_record, NEW.record)::jsonb;
  END IF;
  NEW.list_date := NULL;
  NEW.list_name := '';
  NEW.list_words := '';
  NEW.person_words := '';
  NEW.company_ref := j -> 'company' ->> 'companyId';
  NEW.job_ref := NULL;
  NEW.person_ref := NULL;
  CASE NEW.entity
    WHEN 'companies' THEN
      NEW.company_ref := NULL;
      NEW.list_name := public.app_normalize_text(j ->> 'name');
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j ->> 'name', j ->> 'legalName'));
    WHEN 'contacts' THEN
      NEW.list_name := public.app_normalize_text(concat_ws(' ', j ->> 'firstName', j ->> 'lastName'));
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j ->> 'firstName', j ->> 'lastName', j ->> 'email'));
    WHEN 'jobs' THEN
      NEW.list_date := coalesce(j ->> 'createdAt', j ->> 'dateCreated');
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j ->> 'jobTitle', j ->> 'title', j -> 'company' ->> 'name'));
    ELSE
      c := j -> 'candidate';
      NEW.company_ref := coalesce(j -> 'job' -> 'company' ->> 'companyId', NEW.company_ref);
      NEW.job_ref := j -> 'job' ->> 'jobId';
      NEW.person_ref := c ->> 'candidateId';
      NEW.list_date := coalesce(j ->> 'startDate', j ->> 'createdAt');
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j -> 'job' ->> 'jobTitle', j -> 'job' ->> 'title',
        j -> 'job' -> 'company' ->> 'name', j -> 'company' ->> 'name'));
      NEW.person_words := public.app_normalize_text(concat_ws(' ', c ->> 'name', c ->> 'firstName', c ->> 'lastName', c ->> 'email'));
  END CASE;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

CREATE OR REPLACE TRIGGER jobadder_record_keys BEFORE INSERT OR UPDATE OF entity, record, edited_record ON jobadder_record
  FOR EACH ROW EXECUTE FUNCTION app_jobadder_record_keys();

-- +goose Down
-- Edited records are found by JobAdder's own words again.
UPDATE jobadder_record SET edited_record = NULL, edits = NULL WHERE edits IS NOT NULL;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_jobadder_record_keys() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  j jsonb := '{}';
  c jsonb;
BEGIN
  IF pg_input_is_valid(NEW.record, 'jsonb') THEN
    j := NEW.record::jsonb;
  END IF;
  NEW.list_date := NULL;
  NEW.list_name := '';
  NEW.list_words := '';
  NEW.person_words := '';
  NEW.company_ref := j -> 'company' ->> 'companyId';
  NEW.job_ref := NULL;
  NEW.person_ref := NULL;
  CASE NEW.entity
    WHEN 'companies' THEN
      NEW.company_ref := NULL;
      NEW.list_name := public.app_normalize_text(j ->> 'name');
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j ->> 'name', j ->> 'legalName'));
    WHEN 'contacts' THEN
      NEW.list_name := public.app_normalize_text(concat_ws(' ', j ->> 'firstName', j ->> 'lastName'));
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j ->> 'firstName', j ->> 'lastName', j ->> 'email'));
    WHEN 'jobs' THEN
      NEW.list_date := coalesce(j ->> 'createdAt', j ->> 'dateCreated');
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j ->> 'jobTitle', j ->> 'title', j -> 'company' ->> 'name'));
    ELSE
      c := j -> 'candidate';
      NEW.company_ref := coalesce(j -> 'job' -> 'company' ->> 'companyId', NEW.company_ref);
      NEW.job_ref := j -> 'job' ->> 'jobId';
      NEW.person_ref := c ->> 'candidateId';
      NEW.list_date := coalesce(j ->> 'startDate', j ->> 'createdAt');
      NEW.list_words := public.app_normalize_text(concat_ws(' ', j -> 'job' ->> 'jobTitle', j -> 'job' ->> 'title',
        j -> 'job' -> 'company' ->> 'name', j -> 'company' ->> 'name'));
      NEW.person_words := public.app_normalize_text(concat_ws(' ', c ->> 'name', c ->> 'firstName', c ->> 'lastName', c ->> 'email'));
  END CASE;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

CREATE OR REPLACE TRIGGER jobadder_record_keys BEFORE INSERT OR UPDATE OF entity, record ON jobadder_record
  FOR EACH ROW EXECUTE FUNCTION app_jobadder_record_keys();
DROP INDEX IF EXISTS jobadder_record_edited_idx;
ALTER TABLE jobadder_record
  DROP COLUMN IF EXISTS scored_as,
  DROP COLUMN IF EXISTS edited_at,
  DROP COLUMN IF EXISTS edited_by,
  DROP COLUMN IF EXISTS edit_version,
  DROP COLUMN IF EXISTS edited_record,
  DROP COLUMN IF EXISTS edits,
  DROP COLUMN IF EXISTS set_aside_change,
  DROP COLUMN IF EXISTS set_aside_by,
  DROP COLUMN IF EXISTS set_aside_at;
