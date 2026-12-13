-- jobadder module (1.193.0): JobAdder's history as a read-only archive,
-- brought in exactly as MigratorX extracted it (hp jobadder-import): nothing
-- is cleaned, renamed, merged or worked out on the way in. A person's fields
-- are kept as the JSON text JobAdder sent, byte for byte, with the fields
-- that hold pay taken out into their own table, which the database shows
-- only to roles that may see salaries. Their notes and files are kept too.
-- Archive people are found in candidate search and open on a read-only page;
-- "Bring into HyPlug" makes (or joins) a live candidate, and the archive row
-- then points at them. Keyed by JobAdder's own ids, so the import can run
-- again: it adds what is new and changes nothing a person has brought in.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE jobadder_import (
  id              text PRIMARY KEY DEFAULT new_id('jai') CHECK (id ~ '^jai_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id       text NOT NULL REFERENCES tenant (id),
  snapshot        text NOT NULL CHECK (length(snapshot) <= 200),    -- the export's own snapshot key
  source          text NOT NULL CHECK (length(source) <= 200),      -- the extraction's source fingerprint
  demo            boolean NOT NULL DEFAULT false,                   -- MigratorX's synthetic demo
  counts          jsonb NOT NULL DEFAULT '{}'::jsonb,               -- numbers only, never a value
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  UNIQUE (tenant_id, id)
);

CREATE TABLE jobadder_person (
  id               text PRIMARY KEY DEFAULT new_id('jap') CHECK (id ~ '^jap_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id        text NOT NULL REFERENCES tenant (id),
  jobadder_id      text NOT NULL CHECK (length(jobadder_id) BETWEEN 1 AND 128),
  -- The fields as extracted (JSON text, byte for byte), pay fields taken out.
  record           text NOT NULL,
  -- Of the whole record as extracted, pay too: a later run knows it changed.
  record_sha256    text NOT NULL CHECK (record_sha256 ~ '^[0-9a-f]{64}$'),
  -- Read from the record to show and search it (as written there).
  first_name       text NOT NULL DEFAULT '',
  last_name        text NOT NULL DEFAULT '',
  email            text,
  phone            text,
  mobile           text,
  current_title    text,
  current_employer text,
  last_active_at   timestamptz,  -- the record's last change in JobAdder (or when it was made)
  search_text      text GENERATED ALWAYS AS (
                     app_normalize_text(first_name || ' ' || last_name || ' ' || coalesce(email, ''))
                   ) STORED,
  phone_digits     text GENERATED ALWAYS AS (
                     regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') || '|' || regexp_replace(coalesce(mobile, ''), '[^0-9]', '', 'g')
                   ) STORED,
  -- The live candidate, once brought into HyPlug (made or joined).
  candidate_id     text,
  brought_by       text,
  brought_at       timestamptz,
  import_id        text NOT NULL,
  imported_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, jobadder_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, import_id) REFERENCES jobadder_import (tenant_id, id),
  -- A candidate deleted for good leaves the archive row to bring in again.
  FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE SET NULL (candidate_id),
  CHECK ((candidate_id IS NULL) OR (brought_at IS NOT NULL))
);
CREATE INDEX jobadder_person_search_trgm_idx ON jobadder_person USING gin (search_text gin_trgm_ops);
CREATE INDEX jobadder_person_phone_trgm_idx ON jobadder_person USING gin (phone_digits gin_trgm_ops);
CREATE INDEX jobadder_person_candidate_idx ON jobadder_person (tenant_id, candidate_id) WHERE candidate_id IS NOT NULL;

-- The fields that hold pay, as extracted: [{"path": ["employment", "current",
-- "salary"], "value": <the JSON as written>}], and the whole record as
-- extracted with them (byte for byte). Their own table, so that the
-- database can refuse them: even a buggy query cannot read a row unless the
-- transaction carries candidates.compensation:read (the AI role has no
-- grant on any of these tables at all).
CREATE TABLE jobadder_person_compensation (
  person_id   text PRIMARY KEY,
  tenant_id   text NOT NULL,
  fields      text NOT NULL,
  original    text NOT NULL,
  FOREIGN KEY (tenant_id, person_id) REFERENCES jobadder_person (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE jobadder_note (
  id             text PRIMARY KEY DEFAULT new_id('jan') CHECK (id ~ '^jan_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id      text NOT NULL REFERENCES tenant (id),
  jobadder_id    text NOT NULL CHECK (length(jobadder_id) BETWEEN 1 AND 128),
  record         text NOT NULL,  -- the note as extracted (JSON text, byte for byte)
  record_sha256  text NOT NULL CHECK (record_sha256 ~ '^[0-9a-f]{64}$'),
  kind           text,           -- read from the record to show it, as written there
  subject        text,
  body           text,
  author         text,
  noted_at       timestamptz,
  import_id      text NOT NULL,
  imported_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, jobadder_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, import_id) REFERENCES jobadder_import (tenant_id, id)
);

-- A note can be about several people (JobAdder links a note to each).
CREATE TABLE jobadder_note_person (
  tenant_id  text NOT NULL,
  note_id    text NOT NULL,
  person_id  text NOT NULL,
  PRIMARY KEY (tenant_id, note_id, person_id),
  FOREIGN KEY (tenant_id, note_id) REFERENCES jobadder_note (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, person_id) REFERENCES jobadder_person (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX jobadder_note_person_person_idx ON jobadder_note_person (tenant_id, person_id);

-- A person's files and their notes' files, in the file store (each checked
-- for viruses as an upload is). source_key is where JobAdder served it
-- (candidates/7/attachments/99, notes/<id>/attachments/<id>).
CREATE TABLE jobadder_file (
  id            text PRIMARY KEY DEFAULT new_id('jaf') CHECK (id ~ '^jaf_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  source_key    text NOT NULL CHECK (length(source_key) BETWEEN 1 AND 300),
  person_id     text,
  note_id       text,
  file_name     text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  content_type  text NOT NULL CHECK (length(content_type) <= 200),
  size_bytes    bigint NOT NULL CHECK (size_bytes >= 0),
  sha256        text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key   text NOT NULL,
  meta          text,  -- the file's listing in JobAdder as extracted (its type, date, name)
  import_id     text NOT NULL,
  imported_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_key),
  FOREIGN KEY (tenant_id, person_id) REFERENCES jobadder_person (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, note_id) REFERENCES jobadder_note (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, import_id) REFERENCES jobadder_import (tenant_id, id),
  CHECK (person_id IS NOT NULL OR note_id IS NOT NULL)
);
CREATE INDEX jobadder_file_person_idx ON jobadder_file (tenant_id, person_id);
CREATE INDEX jobadder_file_note_idx ON jobadder_file (tenant_id, note_id);

-- Every table holding tenant data has row-level security (a test checks
-- this). Archive people have no owner in HyPlug, like a candidate nobody
-- owns: only roles that see every candidate see them. Their notes need
-- notes:read, their files documents:read, their pay
-- candidates.compensation:read; only the importer (the system, with every
-- permission) writes pay.
ALTER TABLE jobadder_import ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_import
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE jobadder_person ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_person
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY candidate_scope ON jobadder_person AS RESTRICTIVE FOR SELECT USING (app_scope_all());

ALTER TABLE jobadder_person_compensation ENABLE ROW LEVEL SECURITY;
CREATE POLICY compensation_select ON jobadder_person_compensation FOR SELECT
  USING (tenant_id = app_current_tenant() AND app_has_permission('candidates.compensation:read') AND app_scope_all());
CREATE POLICY compensation_insert ON jobadder_person_compensation FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('candidates.compensation:update'));
CREATE POLICY compensation_update ON jobadder_person_compensation FOR UPDATE
  USING (tenant_id = app_current_tenant() AND app_has_permission('candidates.compensation:update'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('candidates.compensation:update'));
CREATE POLICY compensation_delete ON jobadder_person_compensation FOR DELETE
  USING (tenant_id = app_current_tenant() AND app_has_permission('candidates.compensation:update'));

ALTER TABLE jobadder_note ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_note
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY notes_read ON jobadder_note AS RESTRICTIVE FOR SELECT
  USING (app_has_permission('notes:read') AND app_scope_all());

ALTER TABLE jobadder_note_person ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_note_person
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE jobadder_file ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_file
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY files_read ON jobadder_file AS RESTRICTIVE FOR SELECT
  USING (app_has_permission('documents:read') AND app_scope_all());

-- Bring into HyPlug's review pairs (the same phone, another name) say the
-- newer one came from the JobAdder archive.
ALTER TABLE candidate_duplicate_review DROP CONSTRAINT IF EXISTS candidate_duplicate_review_via_check;
ALTER TABLE candidate_duplicate_review ADD CONSTRAINT candidate_duplicate_review_via_check
  CHECK (via IN ('cv_import', 'careers', 'add_candidate', 'spreadsheet', 'jobadder'));

-- +goose Down
ALTER TABLE candidate_duplicate_review DROP CONSTRAINT IF EXISTS candidate_duplicate_review_via_check;
ALTER TABLE candidate_duplicate_review ADD CONSTRAINT candidate_duplicate_review_via_check
  CHECK (via IN ('cv_import', 'careers', 'add_candidate', 'spreadsheet'));
DROP TABLE IF EXISTS jobadder_file;
DROP TABLE IF EXISTS jobadder_note_person;
DROP TABLE IF EXISTS jobadder_note;
DROP TABLE IF EXISTS jobadder_person_compensation;
DROP TABLE IF EXISTS jobadder_person;
DROP TABLE IF EXISTS jobadder_import;
