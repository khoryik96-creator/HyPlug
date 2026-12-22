-- +goose NO TRANSACTION
-- jobadder module (1.254.0): what the Waiting list sorts, searches and joins
-- a record by, read from its JSON once when it is written: read again for
-- every record on every page, 80,000 contacts took a minute a page.
--
-- list_date: when a job was made, a placement starts (as written).
-- list_name: a company's or contact's name, to sort by.
-- list_words: what the record itself is searched by (a company's names, a
--   contact's name and email, a job's title and company, a placement's job).
-- person_words: a placement's candidate, apart: not searched once they are
--   deleted for good in HyPlug.
-- company_ref, job_ref, person_ref: the JobAdder ids it names.
-- A record jsonb refuses (a NUL or a lone surrogate escape) has none of
-- them: listed, but not searched.
--
-- Safe on a full table: the columns and the trigger are added at once (no
-- rewrite), and the records already there are filled 500 at a time, each
-- batch in a transaction of its own (hence no transaction around the file;
-- every step can run again).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_record
  ADD COLUMN IF NOT EXISTS list_date    text,
  ADD COLUMN IF NOT EXISTS list_name    text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS list_words   text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS person_words text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS company_ref  text,
  ADD COLUMN IF NOT EXISTS job_ref      text,
  ADD COLUMN IF NOT EXISTS person_ref   text;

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

-- The records already there (writing a record again as it is has the trigger read it).
-- +goose StatementBegin
DO $$
DECLARE
  done text := '';
  upto text;
BEGIN
  LOOP
    SELECT max(id) INTO upto FROM (SELECT id FROM jobadder_record WHERE id > done ORDER BY id LIMIT 500) AS batch;
    EXIT WHEN upto IS NULL;
    UPDATE jobadder_record SET record = record WHERE id > done AND id <= upto;
    COMMIT;
    done := upto;
  END LOOP;
END
$$;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER IF EXISTS jobadder_record_keys ON jobadder_record;
DROP FUNCTION IF EXISTS app_jobadder_record_keys();
ALTER TABLE jobadder_record
  DROP COLUMN IF EXISTS person_ref,
  DROP COLUMN IF EXISTS job_ref,
  DROP COLUMN IF EXISTS company_ref,
  DROP COLUMN IF EXISTS person_words,
  DROP COLUMN IF EXISTS list_words,
  DROP COLUMN IF EXISTS list_name,
  DROP COLUMN IF EXISTS list_date;
