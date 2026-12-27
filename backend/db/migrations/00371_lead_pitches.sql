-- leads (1.280.0): pitching a candidate to a company that is hiring. The
-- candidates who fit a lead's ad are found as before (00283). Of a fresh
-- lead, one person is told once of those worth pitching to its company
-- (told_to, told_at: their Today list shows it), and who was pitched is
-- kept (pitched_at, pitched_by), so nobody is pitched there twice. HyPlug
-- itself never writes to a company. Which of a lead's candidates fit its ad
-- well is kept with them (lead_person.fits), to answer "who can I pitch Dana
-- to?"; those found before this say so once they are found again (the
-- fresh leads' within a day).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE lead_pitch (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  lead_id      text NOT NULL REFERENCES job_lead (id) ON DELETE CASCADE,
  candidate_id text NOT NULL CHECK (candidate_id ~ '^cand_[0-9a-hjkmnp-tv-z]{26}$'),
  position     smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 49),
  told_to      text CHECK (length(told_to) <= 40),
  told_at      timestamptz,
  pitched_at   timestamptz,
  pitched_by   text CHECK (length(pitched_by) <= 40),
  PRIMARY KEY (lead_id, candidate_id),
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE,
  CHECK ((told_to IS NULL) = (told_at IS NULL)),
  CHECK ((pitched_by IS NULL) = (pitched_at IS NULL)),
  CHECK (told_at IS NOT NULL OR pitched_at IS NOT NULL)
);
CREATE INDEX lead_pitch_candidate_idx ON lead_pitch (tenant_id, candidate_id);
CREATE INDEX lead_pitch_told_idx ON lead_pitch (tenant_id, told_to, told_at) WHERE told_at IS NOT NULL;
ALTER TABLE lead_pitch ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_pitches ON lead_pitch
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY candidate_scope ON lead_pitch AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

ALTER TABLE lead_person ADD COLUMN fits boolean NOT NULL DEFAULT false;
-- Bola's answer to it offers up to five companies, after the AI's own offers (00323: at most five).
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_actions_check,
  ADD CONSTRAINT assistant_answer_actions_check CHECK (jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) <= 10);

-- The companies with an open lead first seen since then that nobody has
-- contacted yet (ids only): the worker's hourly upkeep finds the candidates
-- for each one's fresh leads, as no one is signed in.
-- +goose StatementBegin
CREATE FUNCTION job_lead_fresh_tenants(since timestamptz) RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT tenant_id FROM job_lead
  WHERE status IN ('new', 'to_contact') AND closed_at IS NULL AND first_seen_at >= since ORDER BY tenant_id
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_lead_fresh_tenants(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_lead_fresh_tenants(timestamptz) TO hiringplug_app;

-- +goose Down
ALTER TABLE assistant_answer DROP CONSTRAINT IF EXISTS assistant_answer_actions_check,
  ADD CONSTRAINT assistant_answer_actions_check CHECK (jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) <= 5) NOT VALID;
ALTER TABLE lead_person DROP COLUMN IF EXISTS fits;
DROP FUNCTION IF EXISTS job_lead_fresh_tenants(timestamptz);
DROP TABLE IF EXISTS lead_pitch;
