-- Nothing an import does asks the paid AI (1.254.13; documents, intake and
-- jobadder modules). A company that brings 80,000 people over from JobAdder
-- must not find its month's AI used up by their CVs.
--
--  * document.imported: the CV came with an import (JobAdder's archive, or
--    very many files dropped at once). Nothing paid ever starts by itself
--    from it: no fit score, no check of a new profile against the open jobs.
--  * document.read_free: the free rules alone read it, as every imported CV,
--    until a person asks for that one CV to be read again.
--  * cv_import.read_free: an import whose files are read so.
--  * jobadder_cv_ai_budget: an owner or admin may choose the AI for some of
--    the archive's résumés, with a fixed budget: how many, and the most
--    tokens. The worker takes a résumé's tokens from it before each paid
--    call (jobadder_cv_ai_take, for the AI worker's role, as
--    ai_allowance_reached), so the budget holds across workers and retries;
--    what it no longer covers is read by the rules.
--  * jobadder_cv_reading.document_id: the candidate's CV the résumé became
--    when its person was brought in, so what the AI still answers about it
--    reaches that CV; with none to reach, the AI is not asked.
--  * job_claim_except_kinds with a lowest priority: some of a worker's slots
--    never take an import's work, so everyone's own never waits for it.
--  * two indexes of the jobs under way by the document or archive person they
--    are for: someone opening one CV moves its jobs forward, and a reading is
--    asked for again only when it has no job left, among 80,000 waiting.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE document
  ADD COLUMN imported  boolean NOT NULL DEFAULT false,
  ADD COLUMN read_free boolean NOT NULL DEFAULT false;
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
  ADD COLUMN ai_tokens_held bigint NOT NULL DEFAULT 0 CHECK (ai_tokens_held >= 0),
  -- The candidate's CV this résumé became (null: not brought in, or not kept as a CV).
  ADD COLUMN document_id    text REFERENCES document (id) ON DELETE SET NULL;
CREATE INDEX jobadder_cv_reading_budget_idx ON jobadder_cv_reading (ai_budget_id) WHERE ai_budget_id IS NOT NULL;
CREATE INDEX jobadder_cv_reading_document_idx ON jobadder_cv_reading (document_id) WHERE document_id IS NOT NULL;

-- Whether an archive résumé's reading (its person and run) may ask the paid
-- AI now, taking p_tokens (the most it can use) from its budget. Taken again
-- by a retry, the attempt before stays counted: it may have been charged.
-- False: no budget, one that no longer covers it, an older run, or nobody to
-- pay it for: the person was brought in and this résumé is none of their CVs
-- (or that CV is in the Bin), or the AI has answered about that CV's same
-- text already (a person asked).
-- +goose StatementBegin
CREATE FUNCTION jobadder_cv_ai_take(p_tenant_id text, p_person_id text, p_run_key text, p_tokens bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  budget text;
BEGIN
  SELECT r.ai_budget_id INTO budget FROM jobadder_cv_reading r
    JOIN jobadder_person p ON p.id = r.person_id AND p.tenant_id = r.tenant_id
    WHERE r.tenant_id = p_tenant_id AND r.person_id = p_person_id AND r.run_key = p_run_key AND r.status = 'reading'
      AND (p.candidate_id IS NULL
        OR (EXISTS (SELECT 1 FROM document d WHERE d.id = r.document_id AND d.binned_at IS NULL)
            AND NOT EXISTS (SELECT 1 FROM document_reading a
              WHERE a.document_id = r.document_id AND a.text_sha256 = r.text_sha256 AND a.ai_answers <> '[]'::jsonb)));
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

-- job_claim_except_kinds (as 00202 left it) for a slot that leaves the least
-- urgent work to others: only jobs of p_lowest or more urgent (a lower number).
-- +goose StatementBegin
CREATE FUNCTION job_claim_except_kinds(p_queue text, p_worker text, p_lease_seconds integer, p_kinds text[], p_lowest smallint)
RETURNS SETOF job
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT job_end_expired(p_queue, NULL);
  UPDATE job
     SET status = 'running',
         attempts = attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lease_seconds),
         updated_at = now()
   WHERE id = (
           SELECT id FROM job
            WHERE queue = p_queue AND priority <= p_lowest AND kind <> ALL (p_kinds)
              AND ((status = 'pending' AND run_after <= now())
                OR (status = 'running' AND locked_until < now() AND attempts < max_attempts))  -- a worker died mid-job
            ORDER BY priority, run_after, id
            LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
  RETURNING *
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_claim_except_kinds(text, text, integer, text[], smallint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_claim_except_kinds(text, text, integer, text[], smallint) TO hiringplug_app, hiringplug_ai;

CREATE INDEX job_document_waiting_idx ON job ((payload->>'documentId')) WHERE status IN ('pending', 'running', 'held');
CREATE INDEX job_person_waiting_idx ON job ((payload->>'personId')) WHERE status IN ('pending', 'running', 'held');

-- +goose Down
DROP INDEX IF EXISTS job_person_waiting_idx;
DROP INDEX IF EXISTS job_document_waiting_idx;
DROP FUNCTION IF EXISTS job_claim_except_kinds(text, text, integer, text[], smallint);
DROP FUNCTION IF EXISTS jobadder_cv_ai_take(text, text, text, bigint);
ALTER TABLE jobadder_cv_reading DROP COLUMN IF EXISTS document_id, DROP COLUMN IF EXISTS ai_tokens_held, DROP COLUMN IF EXISTS ai_budget_id;
DROP TABLE IF EXISTS jobadder_cv_ai_budget;
ALTER TABLE cv_import DROP COLUMN IF EXISTS read_free;
ALTER TABLE document DROP COLUMN IF EXISTS read_free, DROP COLUMN IF EXISTS imported;
