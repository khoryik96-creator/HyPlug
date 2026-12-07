-- Security notices (notifications: "security") can be turned off like the
-- other kinds.
-- +goose Up
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published', 'security']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(muted_kinds, 'security');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published']);
