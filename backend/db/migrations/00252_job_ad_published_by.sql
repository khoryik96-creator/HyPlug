-- +goose Up
-- Who published an ad (1.121.0), so the bell can tell them and the job's
-- owner that it is on the careers page. Null while it is not published, and
-- for ads published before this (their publisher was not kept).
ALTER TABLE job_ad ADD COLUMN published_by text;

-- notifications: "a blind ad is ready" and "an ad is published" can be
-- turned off like the other kinds.
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(array_remove(muted_kinds, 'blind_ad'), 'ad_published');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records', 'mention']);
ALTER TABLE job_ad DROP COLUMN published_by;
