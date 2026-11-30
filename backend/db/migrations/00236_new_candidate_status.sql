-- +goose Up
-- settings (1.72.0): the work status every new candidate starts with when
-- the upload or import gives none (looking, passive, not_looking or placed;
-- no row: none, shown as Unknown). Owners and admins choose it; candidates
-- already in HyPlug keep theirs.
ALTER TABLE tenant_policy DROP CONSTRAINT tenant_policy_key_check;
ALTER TABLE tenant_policy ADD CONSTRAINT tenant_policy_key_check
  CHECK (key IN ('email_salary_visibility', 'salary_calculation', 'new_candidate_availability'));

-- +goose Down
DELETE FROM tenant_policy WHERE key = 'new_candidate_availability';
ALTER TABLE tenant_policy DROP CONSTRAINT tenant_policy_key_check;
ALTER TABLE tenant_policy ADD CONSTRAINT tenant_policy_key_check
  CHECK (key IN ('email_salary_visibility', 'salary_calculation'));
