-- JobAdder's job applications (who was on which job, and how far they got).
--
-- jobadder_record keeps each one as extracted (entity 'applications'), with
--   the HyPlug application it is (target_id) once its candidate is in HyPlug
--   and its job is live; until then it has none. left_out 'no_job': JobAdder
--   has it on no job (only on a job ad). Its person and job are found by the
--   keys the table's trigger reads already (person_ref, job_ref).
-- application.as_in_jobadder: true while an application stands as JobAdder had
--   it: put on the job by the import, and moved by no one in HyPlug since. A
--   later import may move it on, and until someone here does it is in no
--   reminder and no list of who waits too long, the AI does not score it by
--   itself, and a placed one is not in the forecast. NULL for every other
--   (never false, so that an application kept whole by an older merge is put
--   back as it was).
-- Both tables already have row-level security.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE application ADD COLUMN as_in_jobadder boolean CHECK (as_in_jobadder);

ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_entity_check,
  ADD CONSTRAINT jobadder_record_entity_check CHECK (entity IN ('companies', 'contacts', 'jobs', 'placements', 'applications'));
CREATE INDEX jobadder_record_applications_idx ON jobadder_record (tenant_id, person_ref) WHERE entity = 'applications';

-- +goose Down
DROP INDEX IF EXISTS jobadder_record_applications_idx;
DELETE FROM jobadder_record WHERE entity = 'applications';
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_entity_check,
  ADD CONSTRAINT jobadder_record_entity_check CHECK (entity IN ('companies', 'contacts', 'jobs', 'placements'));
ALTER TABLE application DROP COLUMN IF EXISTS as_in_jobadder;
