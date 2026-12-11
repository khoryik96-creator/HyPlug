-- companies module (1.172.0): a company added from Leads (Find HR's "Add to
-- HyPlug" on a job lead) says so, so whoever added it is told in the bell;
-- and that bell item (company_created) can be turned off like the others.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE company ADD COLUMN made_from text CHECK (made_from IN ('lead'));
CREATE INDEX company_made_from_idx ON company (tenant_id, created_by, created_at) WHERE made_from IS NOT NULL;
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published',
                              'security']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(muted_kinds, 'company_created');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published', 'security']);
DROP INDEX company_made_from_idx;
ALTER TABLE company DROP COLUMN made_from;
