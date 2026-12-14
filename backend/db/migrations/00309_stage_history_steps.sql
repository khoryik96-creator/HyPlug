-- pipeline (1.196.5): the stage history records the job's own stage (step)
-- each move was from and to, so a candidate's history names the stages of
-- the job's template ("Screening → Shortlisted"), and a move between two of
-- them under the same category (both Screening) is recorded at all. Reports
-- still count by stage and category: such a move leaves both the same, so
-- none counts it as reaching anything.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE application_stage_change
  ADD COLUMN from_step text CHECK (length(from_step) <= 40),
  ADD COLUMN to_step text CHECK (length(to_step) <= 40);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION application_stage_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO application_stage_change (tenant_id, application_id, from_stage, to_stage, to_category, to_step, changed_by)
    VALUES (NEW.tenant_id, NEW.id, NULL, NEW.stage, NEW.category, NEW.step, app_current_user());
  ELSIF NEW.stage IS DISTINCT FROM OLD.stage OR NEW.category IS DISTINCT FROM OLD.category OR NEW.step IS DISTINCT FROM OLD.step THEN
    INSERT INTO application_stage_change (tenant_id, application_id, from_stage, to_stage, from_category, to_category, from_step, to_step, changed_by)
    VALUES (NEW.tenant_id, NEW.id, OLD.stage, NEW.stage, OLD.category, NEW.category, OLD.step, NEW.step, app_current_user());
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION application_stage_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO application_stage_change (tenant_id, application_id, from_stage, to_stage, to_category, changed_by)
    VALUES (NEW.tenant_id, NEW.id, NULL, NEW.stage, NEW.category, app_current_user());
  ELSIF NEW.stage IS DISTINCT FROM OLD.stage OR NEW.category IS DISTINCT FROM OLD.category THEN
    INSERT INTO application_stage_change (tenant_id, application_id, from_stage, to_stage, from_category, to_category, changed_by)
    VALUES (NEW.tenant_id, NEW.id, OLD.stage, NEW.stage, OLD.category, NEW.category, app_current_user());
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
ALTER TABLE application_stage_change DROP COLUMN IF EXISTS from_step, DROP COLUMN IF EXISTS to_step;
