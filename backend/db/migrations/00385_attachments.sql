-- attachments module: files kept with a contact, a job or a placement
--   (JobAdder's attachments of them, and those added here), the files
--   themselves in blob storage. The subject is checked by the service
--   through its module, and its files go when it does (the Bin), so there
--   is no foreign key.
-- jobadder module: jobadder_file.record_id is now also the contact, job or
--   placement a file is of (so far a company's), document_id what it became;
--   jobadder_record.files_gone_at: when its files went with it for good.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE attachment (
  id            text PRIMARY KEY DEFAULT new_id('att') CHECK (id ~ '^att_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  subject_type  text NOT NULL CHECK (subject_type IN ('contact', 'job', 'placement')),
  subject_id    text NOT NULL CHECK (length(subject_id) BETWEEN 1 AND 40),
  file_name     text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  content_type  text NOT NULL CHECK (length(content_type) BETWEEN 1 AND 255),
  size_bytes    integer NOT NULL CHECK (size_bytes > 0),
  sha256        text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key   text NOT NULL,
  imported_from text CHECK (imported_from IN ('jobadder')),
  source_type   text CHECK (length(source_type) BETWEEN 1 AND 60), -- what it was there (Terms, Reference), as shown
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachment_subject_idx ON attachment (tenant_id, subject_type, subject_id, created_at DESC);

ALTER TABLE attachment ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attachment
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
-- A placement's files (an offer letter, a contract) show pay: seen only by
-- those who may see its salary and fee, and the placement itself (its own
-- row-level security says whose).
CREATE POLICY placement_pay ON attachment AS RESTRICTIVE FOR SELECT
  USING (subject_type <> 'placement'
         OR (app_has_permission('placements:read') AND app_has_permission('placements.fees:read') AND app_has_permission('candidates.compensation:read')
             AND EXISTS (SELECT 1 FROM placement p WHERE p.id = subject_id)));

-- So do the archive's of a placement not made live yet.
CREATE POLICY placement_pay ON jobadder_file AS RESTRICTIVE FOR SELECT
  USING (record_id IS NULL
         OR (app_has_permission('placements.fees:read') AND app_has_permission('candidates.compensation:read'))
         OR NOT EXISTS (SELECT 1 FROM jobadder_record r WHERE r.id = record_id AND r.entity = 'placements'));

-- The records in HyPlug that still have a file to be put on them.
CREATE INDEX jobadder_file_unplaced_idx ON jobadder_file (tenant_id, record_id) WHERE record_id IS NOT NULL AND placed_at IS NULL;

-- Deleted for good in HyPlug (or a placement of someone who was): its files
-- went with it, here too, and no import keeps them again.
ALTER TABLE jobadder_record ADD COLUMN files_gone_at timestamptz;
-- Those deleted for good before this version too: their Bin entry is gone, so
-- nothing would take away files an import kept of them now.
UPDATE jobadder_record r SET files_gone_at = now()
WHERE (r.entity = 'companies' AND r.target_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM company c WHERE c.id = r.target_id))
   OR (r.entity = 'contacts' AND r.target_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contact c WHERE c.id = r.target_id))
   OR (r.entity = 'jobs' AND r.target_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM job_order j WHERE j.id = r.target_id));

-- +goose Down
ALTER TABLE jobadder_record DROP COLUMN IF EXISTS files_gone_at;
DROP INDEX IF EXISTS jobadder_file_unplaced_idx;
DROP POLICY IF EXISTS placement_pay ON jobadder_file;
DELETE FROM jobadder_file f USING jobadder_record r WHERE r.id = f.record_id AND r.entity <> 'companies';
DROP TABLE IF EXISTS attachment;
