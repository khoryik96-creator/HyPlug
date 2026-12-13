-- The CV reader learns from corrections (1.194.0), from every company on
-- the server (the owner's choice: "yes all companies").
--
-- cv_reader_model (documents): the learned scorer's weights, one row per
-- training (learned@version): weights for layout and format clues, per
-- field, with how they did on CVs held out and how many corrections they
-- were trained on. NOT company data: numbers only, never a value, a name or
-- a CV's words (a check refuses any text inside), so it is one table for the
-- whole server with no tenant_id (as exchange_rate), read by every reading.
--
-- cv_reader_run, cv_reader_batch (documents): a training run under way and
-- the numbers each batch of reviewed CVs gave (numbers only, the same
-- check), forgotten once the run is fitted or given up.
--
-- document_reading.ai_checks_saved (documents; company data, under that
-- table's row-level security): of a CV's latest reading, how many of the
-- name, email and phone the learned scorer was sure of, so the AI read the
-- work history without double-checking them.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE cv_reader_run (
  id              text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9]{8,40}$'),
  started_by      text NOT NULL CHECK (started_by IN ('weekly', 'hp cv-learn')),
  min_corrections integer NOT NULL CHECK (min_corrections >= 0),
  batches         integer CHECK (batches >= 0),        -- NULL while its batches are still being queued
  examples        integer NOT NULL DEFAULT 0 CHECK (examples >= 0),
  corrections     integer NOT NULL DEFAULT 0 CHECK (corrections >= 0),
  fit_queued_at   timestamptz,
  version         integer,                             -- the learned scorer it made
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
CREATE INDEX cv_reader_run_started_idx ON cv_reader_run (started_at DESC);

CREATE TABLE cv_reader_batch (
  run_id    text NOT NULL REFERENCES cv_reader_run (id) ON DELETE CASCADE,
  batch     integer NOT NULL CHECK (batch >= 0),
  features  text NOT NULL CHECK (features ~ '^features@[0-9]{1,6}$'),
  rows      jsonb NOT NULL CHECK (jsonb_typeof(rows) = 'object'
                                  AND NOT jsonb_path_exists(rows, 'strict $.** ? (@.type() == "string")')),
  PRIMARY KEY (run_id, batch)
);

CREATE TABLE cv_reader_model (
  version         integer PRIMARY KEY CHECK (version > 0),
  run_id          text NOT NULL CHECK (run_id ~ '^[A-Za-z0-9]{8,40}$'),
  features        text NOT NULL CHECK (features ~ '^features@[0-9]{1,6}$'),
  -- {"email": {"weights": [...], "bias": ..., "sureFrom": ..., "heldOut": ..., ...}, ...}: numbers and
  -- true/false only, under the field names.
  fields          jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'
                    AND (fields - '{fullName,email,phone,location,nationality,residenceCountry,workPass}'::text[]) = '{}'::jsonb
                    AND NOT jsonb_path_exists(fields, 'strict $.** ? (@.type() == "string")')),
  examples        integer NOT NULL CHECK (examples >= 0),
  corrections     integer NOT NULL CHECK (corrections >= 0),
  min_corrections integer NOT NULL CHECK (min_corrections >= 0),
  -- Trained on enough corrections and better than the fixed scores on the CVs held out: readings use it.
  active          boolean NOT NULL,
  trained_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE document_reading
  ADD COLUMN ai_checks_saved smallint NOT NULL DEFAULT 0 CHECK (ai_checks_saved BETWEEN 0 AND 3);

-- The companies with corrections of CV readings, and how many of the
-- fields the scorer learns each has: only ids and counts, for the training
-- run (each company's CVs are then read in a transaction scoped to it).
-- +goose StatementBegin
CREATE FUNCTION cv_reading_correction_tenants() RETURNS TABLE (tenant_id text, corrections integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT r.tenant_id, (count(*) FILTER (WHERE r.field IN ('name', 'email', 'phone', 'location', 'nationality', 'residenceCountry')))::integer
  FROM cv_reading_correction r GROUP BY r.tenant_id ORDER BY r.tenant_id
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION cv_reading_correction_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cv_reading_correction_tenants() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS cv_reading_correction_tenants();
ALTER TABLE document_reading DROP COLUMN IF EXISTS ai_checks_saved;
DROP TABLE IF EXISTS cv_reader_model;
DROP TABLE IF EXISTS cv_reader_batch;
DROP TABLE IF EXISTS cv_reader_run;
