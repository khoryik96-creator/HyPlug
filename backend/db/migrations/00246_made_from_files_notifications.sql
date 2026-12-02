-- +goose Up
-- notifications (1.95.0): a profile made from a CV you uploaded, and a job
-- made from a job description, can be turned off like the other kinds.
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(array_remove(muted_kinds, 'profile_created'), 'job_created');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'client_answer', 'ai_limit', 'stale_records']);
