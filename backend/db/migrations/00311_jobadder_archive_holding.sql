-- jobadder module (1.205.0): the archive as a holding area, to try a
-- JobAdder account out on the real HyPlug before anything of it goes live.
--
-- left_out 'held': a company, contact, job or placement kept in the archive
-- by hp jobadder-import -archive-only, waiting for hp jobadder-release,
-- which makes it live through the same import functions and rules as a
-- plain run (found or made once, HyPlug's Bin respected, nothing fires).
--
-- jobadder_hold: a company whose JobAdder records are held. Set by the
-- first -archive-only run and kept until hp jobadder-release has made
-- everything held live, so that a later run without -archive-only holds
-- too, instead of releasing by accident.
--
-- jobadder_person's keys: what tells that two archive people are one
-- person (JobAdder's own duplicates) and finds those already in HyPlug: the
-- email in lower case, the LinkedIn profile's own part (as
-- app_linkedin_profile reads a candidate's, from the record's
-- social.linkedin; none when the record is not JSON the database reads),
-- and each phone's last nine digits (as the archive's search matches them).
-- Generated from the columns, so they follow every change to them.
--
-- jobadder_bring_batch: a bulk Bring into HyPlug (at most 200 people), run
-- on the core job queue as the user who started it; what happened to each
-- person (made, joined or refused and why: ids, codes and messages only) is
-- kept for its result page.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_left_out_check,
  ADD CONSTRAINT jobadder_record_left_out_check CHECK (left_out IN ('no_company', 'no_job', 'no_start_date', 'in_bin', 'held'));
CREATE INDEX jobadder_record_held_idx ON jobadder_record (tenant_id, entity, id) WHERE left_out = 'held';

CREATE TABLE jobadder_hold (
  tenant_id   text PRIMARY KEY REFERENCES tenant (id),
  held_since  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE jobadder_hold ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_hold
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose StatementBegin
CREATE FUNCTION app_jobadder_linkedin(record text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
  RETURN app_linkedin_profile(record::jsonb -> 'social' ->> 'linkedin');
EXCEPTION WHEN others THEN
  RETURN NULL;
END
$$;
-- +goose StatementEnd

CREATE FUNCTION app_jobadder_phone_key(phone text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN length(d) >= 8 THEN right(d, 9) END
  FROM (SELECT regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') AS d) AS digits
$$;

ALTER TABLE jobadder_person
  ADD COLUMN email_key    text GENERATED ALWAYS AS (nullif(lower(btrim(email)), '')) STORED,
  ADD COLUMN linkedin_key text GENERATED ALWAYS AS (app_jobadder_linkedin(record)) STORED,
  ADD COLUMN phone_key    text GENERATED ALWAYS AS (app_jobadder_phone_key(phone)) STORED,
  ADD COLUMN mobile_key   text GENERATED ALWAYS AS (app_jobadder_phone_key(mobile)) STORED;
CREATE INDEX jobadder_person_email_key_idx ON jobadder_person (tenant_id, email_key) WHERE email_key IS NOT NULL;
CREATE INDEX jobadder_person_linkedin_key_idx ON jobadder_person (tenant_id, linkedin_key) WHERE linkedin_key IS NOT NULL;
CREATE INDEX jobadder_person_phone_key_idx ON jobadder_person (tenant_id, phone_key) WHERE phone_key IS NOT NULL;
CREATE INDEX jobadder_person_mobile_key_idx ON jobadder_person (tenant_id, mobile_key) WHERE mobile_key IS NOT NULL;
-- The archive's list, most recently active first.
CREATE INDEX jobadder_person_waiting_idx ON jobadder_person (tenant_id, last_active_at DESC NULLS LAST, id)
  WHERE candidate_id IS NULL AND erased_at IS NULL;

CREATE TABLE jobadder_bring_batch (
  id           text PRIMARY KEY DEFAULT new_id('jab') CHECK (id ~ '^jab_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  user_id      text NOT NULL,
  person_ids   text[] NOT NULL CHECK (cardinality(person_ids) BETWEEN 1 AND 200),
  -- [{"personId", "outcome": made|joined|refused, "candidateId", "code", "message"}], in the order done
  results      jsonb NOT NULL DEFAULT '[]'::jsonb,
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  error        text CHECK (length(error) <= 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX jobadder_bring_batch_user_idx ON jobadder_bring_batch (tenant_id, user_id, created_at DESC);
ALTER TABLE jobadder_bring_batch ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_bring_batch
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY archive_scope ON jobadder_bring_batch AS RESTRICTIVE FOR SELECT USING (app_scope_all());

-- +goose Down
DROP TABLE IF EXISTS jobadder_bring_batch;
DROP INDEX IF EXISTS jobadder_person_waiting_idx;
ALTER TABLE jobadder_person DROP COLUMN IF EXISTS mobile_key, DROP COLUMN IF EXISTS phone_key,
  DROP COLUMN IF EXISTS linkedin_key, DROP COLUMN IF EXISTS email_key;
DROP FUNCTION IF EXISTS app_jobadder_phone_key(text);
DROP FUNCTION IF EXISTS app_jobadder_linkedin(text);
DROP TABLE IF EXISTS jobadder_hold;
DROP INDEX IF EXISTS jobadder_record_held_idx;
UPDATE jobadder_record SET left_out = NULL WHERE left_out = 'held';
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_left_out_check,
  ADD CONSTRAINT jobadder_record_left_out_check CHECK (left_out IN ('no_company', 'no_job', 'no_start_date', 'in_bin'));
