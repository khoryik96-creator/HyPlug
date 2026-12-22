-- Nothing an import does asks the paid AI (1.254.5; documents, intake and
-- jobadder modules). A company that brings 80,000 people over from JobAdder
-- must not find its month's AI used up by their CVs.
--
--  * document.read_free: the CV came with an import (JobAdder's archive, or
--    very many files dropped at once), so the free rules alone read it and
--    nothing paid starts by itself from it (no fit score, no check of a new
--    profile against the open jobs), until a person reads it again.
--  * cv_import.read_free: an import whose files are read so.
--  * jobadder_cv_ai_budget: an owner or admin may choose the AI for some of
--    the archive's résumés, with a fixed budget: how many, and the most
--    tokens. The worker takes a résumé's tokens from it before each paid
--    call (jobadder_cv_ai_take, for the AI worker's role, as
--    ai_allowance_reached), so the budget holds across workers and retries;
--    what it no longer covers is read by the rules.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE document ADD COLUMN read_free boolean NOT NULL DEFAULT false;
ALTER TABLE cv_import ADD COLUMN read_free boolean NOT NULL DEFAULT false;

CREATE TABLE jobadder_cv_ai_budget (
  id           text PRIMARY KEY DEFAULT new_id('jcb'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  cvs          integer NOT NULL CHECK (cvs BETWEEN 1 AND 100000),   -- how many résumés were chosen
  tokens       bigint NOT NULL CHECK (tokens > 0),                  -- the most they may use together
  -- Used, with what each reading under way holds (jobadder_cv_reading.ai_tokens_held).
  tokens_used  bigint NOT NULL DEFAULT 0 CHECK (tokens_used >= 0),
  requested_by text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobadder_cv_ai_budget_tenant_idx ON jobadder_cv_ai_budget (tenant_id, created_at DESC);
ALTER TABLE jobadder_cv_ai_budget ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_cv_ai_budget
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE jobadder_cv_reading
  -- The budget this reading may use the AI from (null: the free rules alone).
  ADD COLUMN ai_budget_id   text REFERENCES jobadder_cv_ai_budget (id) ON DELETE SET NULL,
  -- What it took from the budget and has not reported spent yet.
  ADD COLUMN ai_tokens_held bigint NOT NULL DEFAULT 0 CHECK (ai_tokens_held >= 0);
CREATE INDEX jobadder_cv_reading_budget_idx ON jobadder_cv_reading (ai_budget_id) WHERE ai_budget_id IS NOT NULL;

-- Whether an archive résumé's reading (its person and run) may ask the paid
-- AI now, taking p_tokens (the most it can use) from its budget. Taken again
-- by a retry, the attempt before stays counted: it may have been charged.
-- False: no budget, one that no longer covers it, or an older run.
-- +goose StatementBegin
CREATE FUNCTION jobadder_cv_ai_take(p_tenant_id text, p_person_id text, p_run_key text, p_tokens bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  budget text;
BEGIN
  SELECT ai_budget_id INTO budget FROM jobadder_cv_reading
    WHERE tenant_id = p_tenant_id AND person_id = p_person_id AND run_key = p_run_key AND status = 'reading';
  IF budget IS NULL OR p_tokens IS NULL OR p_tokens <= 0 THEN
    RETURN false;
  END IF;
  UPDATE jobadder_cv_ai_budget SET tokens_used = tokens_used + p_tokens
    WHERE id = budget AND tenant_id = p_tenant_id AND tokens_used + p_tokens <= tokens;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE jobadder_cv_reading SET ai_tokens_held = p_tokens
    WHERE tenant_id = p_tenant_id AND person_id = p_person_id AND run_key = p_run_key;
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION jobadder_cv_ai_take(text, text, text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION jobadder_cv_ai_take(text, text, text, bigint) TO hiringplug_app, hiringplug_ai;

-- +goose Down
DROP FUNCTION IF EXISTS jobadder_cv_ai_take(text, text, text, bigint);
ALTER TABLE jobadder_cv_reading DROP COLUMN IF EXISTS ai_tokens_held, DROP COLUMN IF EXISTS ai_budget_id;
DROP TABLE IF EXISTS jobadder_cv_ai_budget;
ALTER TABLE cv_import DROP COLUMN IF EXISTS read_free;
ALTER TABLE document DROP COLUMN IF EXISTS read_free;
