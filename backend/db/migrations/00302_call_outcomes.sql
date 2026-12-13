-- +goose Up
-- call outcomes (1.195.0, notes module): how a call ended, in one tap, kept
-- on the call's note: interested, not now, not interested, call back, no
-- answer, voicemail. Only on calls with a candidate or a client's contact
-- (a screening call, a call, an update call, a business development call),
-- never on a reference check, a client meeting or an internal interview.
-- Row-level security is unchanged: note's policies (00011, 00012) already
-- keep a company's notes, and sensitive ones, to who may read them.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE note
  ADD COLUMN outcome text CHECK (outcome IN ('interested', 'not_now', 'not_interested', 'call_back', 'no_answer', 'voicemail')),
  ADD CONSTRAINT note_outcome_kind_check CHECK (outcome IS NULL OR kind IN ('screening', 'call', 'update_call', 'bd_call'));
-- The weekly gather reads each company's calls with an outcome, newest first.
CREATE INDEX note_outcome_idx ON note (tenant_id, created_at DESC) WHERE outcome IS NOT NULL;

-- An outcome suggested while a call is being saved, for whoever asked: the
-- outcome only (never the note's words), kept an hour. Company data.
CREATE TABLE call_outcome_suggestion (
  id          text PRIMARY KEY DEFAULT new_id('cos') CHECK (id ~ '^cos_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id   text NOT NULL REFERENCES tenant (id),
  created_by  text NOT NULL,
  status      text NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'done', 'none')),
  outcome     text CHECK (outcome IN ('interested', 'not_now', 'not_interested', 'call_back', 'no_answer', 'voicemail')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK ((status = 'done') = (outcome IS NOT NULL))
);
CREATE INDEX call_outcome_suggestion_age_idx ON call_outcome_suggestion (tenant_id, created_at);
ALTER TABLE call_outcome_suggestion ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON call_outcome_suggestion
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- The outcome model learned from the calls saved with an outcome at every
-- company on the server (the owner allows learning from all of them): only
-- numbers, a weight per outcome for each of the meaning model's 384 numbers,
-- never a call's words. NOT company data: one row for the whole server (no
-- tenant_id, so no row-level security), read by every company, written only
-- through call_outcome_gathered() and call_outcome_model_save() by the Go
-- worker's jobs.
CREATE TABLE call_outcome_model (
  id          boolean PRIMARY KEY DEFAULT true CHECK (id),
  examples    integer NOT NULL DEFAULT 0 CHECK (examples >= 0),  -- calls with an outcome counted at the last gather
  gathered_at timestamptz NOT NULL DEFAULT now(),
  model       text CHECK (length(model) <= 200),                 -- the meaning model the calls were read with
  labels      text[] NOT NULL DEFAULT '{}' CHECK (cardinality(labels) <= 6),
  weights     real[] NOT NULL DEFAULT '{}' CHECK (cardinality(weights) = 384 * cardinality(labels)),
  bias        real[] NOT NULL DEFAULT '{}' CHECK (cardinality(bias) = cardinality(labels)),
  learned     integer NOT NULL DEFAULT 0 CHECK (learned >= 0),   -- the calls the weights were learned from
  held_out    integer NOT NULL DEFAULT 0 CHECK (held_out >= 0),
  accuracy    real CHECK (accuracy BETWEEN 0 AND 1),
  baseline    real CHECK (baseline BETWEEN 0 AND 1),
  active      boolean NOT NULL DEFAULT false,                     -- suggests outcomes (enough calls, and it beat the baseline)
  trained_at  timestamptz,
  CHECK (NOT active OR cardinality(labels) >= 2)
);
REVOKE INSERT, UPDATE, DELETE ON call_outcome_model FROM hiringplug_app;

-- +goose StatementBegin
-- A gather counted the calls with an outcome: below the fewest a model is
-- learned from (p_enough false), the model is put aside (no suggestions).
CREATE FUNCTION call_outcome_gathered(p_examples integer, p_enough boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO call_outcome_model (id, examples, gathered_at) VALUES (true, p_examples, now())
  ON CONFLICT (id) DO UPDATE SET examples = EXCLUDED.examples, gathered_at = EXCLUDED.gathered_at,
    active = call_outcome_model.active AND p_enough,
    labels = CASE WHEN p_enough THEN call_outcome_model.labels ELSE '{}' END,
    weights = CASE WHEN p_enough THEN call_outcome_model.weights ELSE '{}' END,
    bias = CASE WHEN p_enough THEN call_outcome_model.bias ELSE '{}' END
$$;

-- The model learned (or, inactive, why there is none to use).
CREATE FUNCTION call_outcome_model_save(p_model text, p_labels text[], p_weights real[], p_bias real[],
  p_learned integer, p_held_out integer, p_accuracy real, p_baseline real, p_active boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO call_outcome_model (id, examples, model, labels, weights, bias, learned, held_out, accuracy, baseline, active, trained_at)
  VALUES (true, p_learned, p_model, p_labels, p_weights, p_bias, p_learned, p_held_out, p_accuracy, p_baseline, p_active, now())
  ON CONFLICT (id) DO UPDATE SET model = EXCLUDED.model, labels = EXCLUDED.labels, weights = EXCLUDED.weights,
    bias = EXCLUDED.bias, learned = EXCLUDED.learned, held_out = EXCLUDED.held_out, accuracy = EXCLUDED.accuracy,
    baseline = EXCLUDED.baseline, active = EXCLUDED.active, trained_at = EXCLUDED.trained_at
$$;

-- When the next gather is due: a week after the last, or now when there was
-- none. NULL when one is already waiting, running or held after a restore
-- (other than p_running, the job asking), so the server has one. Locked
-- until the caller's transaction ends, so two workers cannot both queue one.
CREATE FUNCTION call_outcome_gather_due(p_running text DEFAULT NULL) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  last_gather timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('call_outcome.gather'));
  IF EXISTS (SELECT 1 FROM job WHERE kind = 'call_outcome.gather' AND status IN ('pending', 'running', 'held')
               AND id IS DISTINCT FROM p_running) THEN
    RETURN NULL;
  END IF;
  SELECT gathered_at INTO last_gather FROM call_outcome_model;
  RETURN greatest(now(), coalesce(last_gather + interval '7 days', now()));
END
$$;

-- Every company on the server, by id only (the first made first): the
-- gather reads each one's calls in a transaction scoped to it, and runs in
-- the first one's queue.
CREATE FUNCTION call_outcome_tenants() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM tenant ORDER BY created_at, id
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION call_outcome_gathered(integer, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION call_outcome_model_save(text, text[], real[], real[], integer, integer, real, real, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION call_outcome_gather_due(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION call_outcome_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION call_outcome_gathered(integer, boolean) TO hiringplug_app;
GRANT EXECUTE ON FUNCTION call_outcome_model_save(text, text[], real[], real[], integer, integer, real, real, boolean) TO hiringplug_app;
GRANT EXECUTE ON FUNCTION call_outcome_gather_due(text) TO hiringplug_app;
GRANT EXECUTE ON FUNCTION call_outcome_tenants() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS call_outcome_tenants();
DROP FUNCTION IF EXISTS call_outcome_gather_due(text);
DROP FUNCTION IF EXISTS call_outcome_model_save(text, text[], real[], real[], integer, integer, real, real, boolean);
DROP FUNCTION IF EXISTS call_outcome_gathered(integer, boolean);
DROP TABLE IF EXISTS call_outcome_model;
DROP TABLE IF EXISTS call_outcome_suggestion;
DROP INDEX IF EXISTS note_outcome_idx;
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_outcome_kind_check, DROP COLUMN IF EXISTS outcome;
