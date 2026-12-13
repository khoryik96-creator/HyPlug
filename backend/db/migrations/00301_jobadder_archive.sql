-- jobadder module (1.193.0): JobAdder's history as a read-only archive,
-- brought in exactly as MigratorX extracted it (hp jobadder-import): nothing
-- is cleaned, renamed, merged or worked out on the way in. A person's fields
-- are kept as the JSON text JobAdder sent, byte for byte, with the fields
-- that hold pay taken out into their own table, which the database shows
-- only to roles that may see salaries. Their notes and files are kept too.
-- Archive people are found in candidate search and open on a read-only page;
-- "Bring into HyPlug" makes (or joins) a live candidate, and the archive row
-- then points at them (a merge moves it to the candidate kept; one deleted
-- for good takes the archive's record of them along). Keyed by JobAdder's
-- own ids, so the import can run again: it adds what is new and changes
-- nothing a person has brought in.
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
  -- That candidate was deleted for good (the Bin): the record, pay, files
  -- and the notes only about them went with them; the row stays, emptied,
  -- so that a later import leaves them out rather than bringing them back.
  erased_at        timestamptz,
  import_id        text NOT NULL,
  imported_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, jobadder_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, import_id) REFERENCES jobadder_import (tenant_id, id),
  -- A candidate deleted for good: the row is emptied first (erased_at).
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

-- Part 2: the rest of the account (1.193.0). JobAdder's companies and
-- contacts are matched to HyPlug's by the duplicate rules' exact keys (a
-- company's website or name, a contact's email or name at the company;
-- never a lookalike), else made, marked as from JobAdder. Its jobs and
-- placements become HyPlug's (a job's JobAdder status kept as written), the
-- placements' salary and fee in placement_money behind
-- placements.fees:read, so reports and a client's billing count them. Its
-- invoices are kept in jobadder_invoice (HyPlug has no invoices of its own
-- to put them in) behind the same permission. Nothing imported fires
-- anything: the import audits as jobadder.* only (webhooks and automations
-- listen for none of them), queues no job, and an imported placement can
-- be neither changed nor invoiced in HyPlug.
ALTER TABLE company ADD COLUMN imported_from text CHECK (imported_from IN ('jobadder'));
ALTER TABLE contact ADD COLUMN imported_from text CHECK (imported_from IN ('jobadder'));
ALTER TABLE job_order
  ADD COLUMN imported_from text CHECK (imported_from IN ('jobadder')),
  ADD COLUMN source_status text CHECK (length(source_status) <= 200);  -- JobAdder's status as written there

-- An imported placement has no application when its person is only in the
-- archive: it names its job, the archive person and the name JobAdder gave.
-- Row-level security shows it (app_sees_application of no application) only
-- to roles that see every candidate, as the archive itself.
ALTER TABLE placement
  ALTER COLUMN application_id DROP NOT NULL,
  ADD COLUMN job_order_id       text,
  ADD COLUMN imported_from      text CHECK (imported_from IN ('jobadder')),
  ADD COLUMN source_status      text CHECK (length(source_status) <= 200),
  ADD COLUMN candidate_name     text CHECK (length(candidate_name) <= 300),
  ADD COLUMN jobadder_person_id text,
  ADD CONSTRAINT placement_imported CHECK (
    (imported_from IS NULL AND application_id IS NOT NULL AND job_order_id IS NULL AND jobadder_person_id IS NULL)
    OR (imported_from IS NOT NULL AND application_id IS NULL AND job_order_id IS NOT NULL)),
  ADD CONSTRAINT placement_job_fk FOREIGN KEY (tenant_id, job_order_id) REFERENCES job_order (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT placement_jobadder_person_fk FOREIGN KEY (tenant_id, jobadder_person_id)
    REFERENCES jobadder_person (tenant_id, id) ON DELETE SET NULL (jobadder_person_id);
CREATE INDEX placement_job_idx ON placement (tenant_id, job_order_id) WHERE job_order_id IS NOT NULL;
CREATE INDEX placement_jobadder_person_idx ON placement (tenant_id, jobadder_person_id) WHERE jobadder_person_id IS NOT NULL;

-- Each company, contact, job and placement record as extracted (pay fields
-- taken out, as a person's are), keyed by JobAdder's id, and the HyPlug
-- record it is: made from it, or (a company or contact) matched, and how.
-- left_out says why one is only here (a job with no company, a placement
-- with no job or start date).
CREATE TABLE jobadder_record (
  id              text PRIMARY KEY DEFAULT new_id('jar') CHECK (id ~ '^jar_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id       text NOT NULL REFERENCES tenant (id),
  entity          text NOT NULL CHECK (entity IN ('companies', 'contacts', 'jobs', 'placements')),
  jobadder_id     text NOT NULL CHECK (length(jobadder_id) BETWEEN 1 AND 128),
  record          text NOT NULL,
  record_sha256   text NOT NULL CHECK (record_sha256 ~ '^[0-9a-f]{64}$'),
  target_id       text,
  target_version  integer,  -- a job's version as the import left it: a later run changes only a job no one has since
  matched_by      text CHECK (matched_by IN ('website', 'name', 'email')),
  left_out        text CHECK (left_out IN ('no_company', 'no_job', 'no_start_date')),
  import_id       text NOT NULL,
  imported_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entity, jobadder_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, import_id) REFERENCES jobadder_import (tenant_id, id),
  CHECK (target_id IS NULL OR left_out IS NULL)
);
CREATE INDEX jobadder_record_target_idx ON jobadder_record (tenant_id, target_id) WHERE target_id IS NOT NULL;

-- Their pay fields (a job's salary and fee, a placement's), as a person's:
-- seen only with both placements.fees:read and candidates.compensation:read.
CREATE TABLE jobadder_record_pay (
  record_id  text PRIMARY KEY,
  tenant_id  text NOT NULL,
  fields     text NOT NULL,
  original   text NOT NULL,
  FOREIGN KEY (tenant_id, record_id) REFERENCES jobadder_record (tenant_id, id) ON DELETE CASCADE
);

-- JobAdder's invoices (a job's retained invoices), each as extracted with
-- what is read from it to count it: its number, date, amount and currency
-- as written. Fee data: seen only with placements.fees:read.
CREATE TABLE jobadder_invoice (
  id               text PRIMARY KEY DEFAULT new_id('jav') CHECK (id ~ '^jav_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id        text NOT NULL REFERENCES tenant (id),
  jobadder_id      text NOT NULL CHECK (length(jobadder_id) BETWEEN 1 AND 260),  -- <job id>/<invoice id>
  job_jobadder_id  text NOT NULL CHECK (length(job_jobadder_id) BETWEEN 1 AND 128),
  job_order_id     text,
  record           text NOT NULL,
  record_sha256    text NOT NULL CHECK (record_sha256 ~ '^[0-9a-f]{64}$'),
  invoice_number   text CHECK (length(invoice_number) <= 200),
  invoiced_on      date,
  amount           text CHECK (length(amount) <= 60),
  currency         text CHECK (length(currency) <= 20),
  status           text CHECK (length(status) <= 200),
  import_id        text NOT NULL,
  imported_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, jobadder_id),
  FOREIGN KEY (tenant_id, import_id) REFERENCES jobadder_import (tenant_id, id),
  FOREIGN KEY (tenant_id, job_order_id) REFERENCES job_order (tenant_id, id) ON DELETE SET NULL (job_order_id)
);
CREATE INDEX jobadder_invoice_job_idx ON jobadder_invoice (tenant_id, job_order_id) WHERE job_order_id IS NOT NULL;

ALTER TABLE jobadder_record ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_record
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY archive_scope ON jobadder_record AS RESTRICTIVE FOR SELECT USING (app_scope_all());

ALTER TABLE jobadder_record_pay ENABLE ROW LEVEL SECURITY;
CREATE POLICY pay_select ON jobadder_record_pay FOR SELECT
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read')
         AND app_has_permission('candidates.compensation:read') AND app_scope_all());
CREATE POLICY pay_insert ON jobadder_record_pay FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update')
              AND app_has_permission('candidates.compensation:update'));
CREATE POLICY pay_update ON jobadder_record_pay FOR UPDATE
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update')
         AND app_has_permission('candidates.compensation:update'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update')
              AND app_has_permission('candidates.compensation:update'));
CREATE POLICY pay_delete ON jobadder_record_pay FOR DELETE
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update')
         AND app_has_permission('candidates.compensation:update'));

ALTER TABLE jobadder_invoice ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoice_select ON jobadder_invoice FOR SELECT
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read') AND app_scope_all());
CREATE POLICY invoice_insert ON jobadder_invoice FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update'));
CREATE POLICY invoice_update ON jobadder_invoice FOR UPDATE
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update'));
CREATE POLICY invoice_delete ON jobadder_invoice FOR DELETE
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:update'));

-- +goose Down
DROP TABLE IF EXISTS jobadder_invoice;
DROP TABLE IF EXISTS jobadder_record_pay;
DROP TABLE IF EXISTS jobadder_record;
DELETE FROM placement WHERE imported_from IS NOT NULL;
ALTER TABLE placement DROP CONSTRAINT IF EXISTS placement_imported, DROP CONSTRAINT IF EXISTS placement_job_fk,
  DROP CONSTRAINT IF EXISTS placement_jobadder_person_fk,
  DROP COLUMN IF EXISTS jobadder_person_id, DROP COLUMN IF EXISTS candidate_name, DROP COLUMN IF EXISTS source_status,
  DROP COLUMN IF EXISTS imported_from, DROP COLUMN IF EXISTS job_order_id;
ALTER TABLE placement ALTER COLUMN application_id SET NOT NULL;
ALTER TABLE job_order DROP COLUMN IF EXISTS source_status, DROP COLUMN IF EXISTS imported_from;
ALTER TABLE contact DROP COLUMN IF EXISTS imported_from;
ALTER TABLE company DROP COLUMN IF EXISTS imported_from;
ALTER TABLE candidate_duplicate_review DROP CONSTRAINT IF EXISTS candidate_duplicate_review_via_check;
ALTER TABLE candidate_duplicate_review ADD CONSTRAINT candidate_duplicate_review_via_check
  CHECK (via IN ('cv_import', 'careers', 'add_candidate', 'spreadsheet'));
DROP TABLE IF EXISTS jobadder_file;
DROP TABLE IF EXISTS jobadder_note_person;
DROP TABLE IF EXISTS jobadder_note;
DROP TABLE IF EXISTS jobadder_person_compensation;
DROP TABLE IF EXISTS jobadder_person;
DROP TABLE IF EXISTS jobadder_import;
