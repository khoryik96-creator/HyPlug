-- jobadder module: a company's files, and what else of it goes into HyPlug.
--
-- jobadder_file.record_id: the company a file is of (a person's and a
--   note's files keep person_id and note_id). placed_at: when it was put on
--   the company in HyPlug; document_id: the document it became there (NULL:
--   it could not be, and stays here).
-- jobadder_record.details_at: when a company made live was given what else
--   JobAdder has of it (its category, LinkedIn page, place), in what is
--   empty in HyPlug. NULL: still to do, for those made live before too.
-- jobadder_record.matched_by: a company is found in HyPlug by its LinkedIn
--   page too, as the duplicate check does.
-- company_document.section: a third, other, for files that are neither
--   terms of business nor benefits.
--
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_file
  ADD COLUMN record_id text,
  ADD COLUMN placed_at timestamptz,
  ADD COLUMN document_id text CHECK (document_id IS NULL OR placed_at IS NOT NULL),
  ADD FOREIGN KEY (tenant_id, record_id) REFERENCES jobadder_record (tenant_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT jobadder_file_check,
  ADD CONSTRAINT jobadder_file_owner_check CHECK (person_id IS NOT NULL OR note_id IS NOT NULL OR record_id IS NOT NULL);
CREATE INDEX jobadder_file_record_idx ON jobadder_file (tenant_id, record_id) WHERE record_id IS NOT NULL;

ALTER TABLE jobadder_record ADD COLUMN details_at timestamptz;
CREATE INDEX jobadder_record_details_idx ON jobadder_record (tenant_id, id)
  WHERE entity = 'companies' AND target_id IS NOT NULL AND details_at IS NULL;

ALTER TABLE jobadder_record
  DROP CONSTRAINT jobadder_record_matched_by_check,
  ADD CONSTRAINT jobadder_record_matched_by_check CHECK (matched_by IN ('website', 'linkedin', 'name', 'email'));

ALTER TABLE company_document DROP CONSTRAINT company_document_section_check;
ALTER TABLE company_document ADD CONSTRAINT company_document_section_check CHECK (section IN ('terms', 'benefits', 'other'));

-- +goose Down
UPDATE company_document SET section = 'terms' WHERE section = 'other';
ALTER TABLE company_document DROP CONSTRAINT company_document_section_check;
ALTER TABLE company_document ADD CONSTRAINT company_document_section_check CHECK (section IN ('terms', 'benefits'));
UPDATE jobadder_record SET matched_by = 'name' WHERE matched_by = 'linkedin';
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_matched_by_check;
ALTER TABLE jobadder_record ADD CONSTRAINT jobadder_record_matched_by_check CHECK (matched_by IN ('website', 'name', 'email'));
DROP INDEX IF EXISTS jobadder_record_details_idx;
ALTER TABLE jobadder_record DROP COLUMN IF EXISTS details_at;
DELETE FROM jobadder_file WHERE person_id IS NULL AND note_id IS NULL;
ALTER TABLE jobadder_file DROP CONSTRAINT IF EXISTS jobadder_file_owner_check;
ALTER TABLE jobadder_file ADD CONSTRAINT jobadder_file_check CHECK (person_id IS NOT NULL OR note_id IS NOT NULL);
DROP INDEX IF EXISTS jobadder_file_record_idx;
ALTER TABLE jobadder_file DROP COLUMN IF EXISTS document_id, DROP COLUMN IF EXISTS placed_at, DROP COLUMN IF EXISTS record_id;
