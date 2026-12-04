-- A note's reminders (/date, 1.131.0): each a task for the note's author,
-- due on the day picked, with the note and the record it is on, so the bell
-- that day links to it. Deleting the note deletes them.
-- +goose Up
ALTER TABLE recruiter_task
  ADD COLUMN note_id text,
  ADD COLUMN subject_type text CHECK (subject_type IN ('candidate', 'contact', 'company', 'job')),
  ADD COLUMN subject_id text,
  ADD CONSTRAINT recruiter_task_subject_complete CHECK ((subject_type IS NULL) = (subject_id IS NULL));
CREATE INDEX recruiter_task_note_idx ON recruiter_task (tenant_id, note_id) WHERE note_id IS NOT NULL;
CREATE INDEX recruiter_task_subject_idx ON recruiter_task (tenant_id, subject_type, subject_id) WHERE subject_id IS NOT NULL;

-- +goose Down
DROP INDEX recruiter_task_subject_idx;
DROP INDEX recruiter_task_note_idx;
ALTER TABLE recruiter_task
  DROP CONSTRAINT recruiter_task_subject_complete,
  DROP COLUMN subject_id,
  DROP COLUMN subject_type,
  DROP COLUMN note_id;
