-- +goose Up
-- Job brief (1.308.0). A call with a client's contact in which the client
-- said what a job asks for is tagged so (note.job_brief): a business
-- development call, an update call or a client meeting, nothing else.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE note ADD COLUMN job_brief boolean NOT NULL DEFAULT false;
ALTER TABLE note ADD CONSTRAINT note_job_brief_check
  CHECK (NOT job_brief OR (subject_type = 'contact' AND kind IN ('bd_call', 'update_call', 'client_meeting')));
CREATE INDEX note_job_brief_idx ON note (tenant_id, subject_id, id DESC) WHERE job_brief;

-- Which of them a job uses beside its description (jobs module). A choice
-- goes with its job and with its note, and shows only with its note.
CREATE TABLE job_brief (
  tenant_id text NOT NULL REFERENCES tenant (id),
  job_id    text NOT NULL,
  note_id   text NOT NULL REFERENCES note (id) ON DELETE CASCADE,
  added_by  text NOT NULL,
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, note_id),
  FOREIGN KEY (tenant_id, job_id) REFERENCES job_order (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX job_brief_note_idx ON job_brief (note_id);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE job_brief ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON job_brief
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON job_brief AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));

-- Which brief a check of a job's possible candidates was made with: told by
-- its fingerprint, none for none. Another one now: they may be read again.
ALTER TABLE talent_search ADD COLUMN brief_hash text CHECK (length(brief_hash) <= 64);

-- +goose Down
ALTER TABLE talent_search DROP COLUMN IF EXISTS brief_hash;
DROP TABLE IF EXISTS job_brief;
DROP INDEX IF EXISTS note_job_brief_idx;
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_job_brief_check, DROP COLUMN IF EXISTS job_brief;
