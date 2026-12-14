-- jobadder module (review of 1.196.0): a JobAdder company or contact that is
-- one in HyPlug's Bin is not used, and no other is made beside it (one of
-- the same name or email would stop its restore). It stays in the archive,
-- with what hangs off it (a company's contacts, a job of that company or
-- contact, the job's placements), left out as in_bin until it is restored:
-- a later run brings them in then.

-- +goose Up
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_left_out_check,
  ADD CONSTRAINT jobadder_record_left_out_check CHECK (left_out IN ('no_company', 'no_job', 'no_start_date', 'in_bin'));

-- +goose Down
UPDATE jobadder_record SET left_out = 'no_company' WHERE left_out = 'in_bin' AND entity IN ('companies', 'contacts', 'jobs');
UPDATE jobadder_record SET left_out = 'no_job' WHERE left_out = 'in_bin';
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_left_out_check,
  ADD CONSTRAINT jobadder_record_left_out_check CHECK (left_out IN ('no_company', 'no_job', 'no_start_date'));
