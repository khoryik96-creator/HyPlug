-- identity (1.62.x review): each person's favourites carry a version, raised
-- by every save and by a word renamed in Settings, so a save from older
-- favourites (another tab, or before a rename) is refused instead of undoing
-- that change.
-- reports: the performance report's days to first CV count CVs emailed from
-- a candidate on a job too; these indexes find a job's earlier CV emails
-- without reading every email.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE user_preference ADD COLUMN favourites_version integer NOT NULL DEFAULT 0;

-- +goose StatementBegin
-- As in 00211, and the favourites renamed get a new version.
CREATE OR REPLACE FUNCTION app_rename_favourite(p_kind text, p_from text, p_to text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT app_has_permission('settings:manage') THEN
    RAISE EXCEPTION 'settings:manage is needed to rename a word' USING ERRCODE = '42501';
  END IF;
  UPDATE user_preference SET favourites = jsonb_set(favourites, ARRAY[p_kind],
      to_jsonb(app_rename_word(ARRAY(SELECT jsonb_array_elements_text(favourites -> p_kind)), p_from, p_to))),
    favourites_version = favourites_version + 1, updated_at = now()
  WHERE tenant_id = app_current_tenant() AND jsonb_typeof(favourites -> p_kind) = 'array'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(favourites -> p_kind) f WHERE lower(f) = lower(p_from));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
-- +goose StatementEnd

CREATE INDEX email_cv_application_idx ON email (tenant_id, application_id, created_at)
  WHERE application_id IS NOT NULL AND cardinality(cv_candidate_ids) > 0;
CREATE INDEX email_candidate_application_idx ON email_candidate (tenant_id, application_id)
  WHERE application_id IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS email_candidate_application_idx;
DROP INDEX IF EXISTS email_cv_application_idx;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_rename_favourite(p_kind text, p_from text, p_to text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF NOT app_has_permission('settings:manage') THEN
    RAISE EXCEPTION 'settings:manage is needed to rename a word' USING ERRCODE = '42501';
  END IF;
  UPDATE user_preference SET favourites = jsonb_set(favourites, ARRAY[p_kind],
      to_jsonb(app_rename_word(ARRAY(SELECT jsonb_array_elements_text(favourites -> p_kind)), p_from, p_to))),
    updated_at = now()
  WHERE tenant_id = app_current_tenant() AND jsonb_typeof(favourites -> p_kind) = 'array'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(favourites -> p_kind) f WHERE lower(f) = lower(p_from));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
-- +goose StatementEnd
ALTER TABLE user_preference DROP COLUMN IF EXISTS favourites_version;
