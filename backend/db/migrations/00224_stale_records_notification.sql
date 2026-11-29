-- The morning email's monthly line about stale records (1.54.0) becomes a
-- kind a user can turn off, like the others: "stale_records". The list of
-- kinds a user may turn off also gains "client_answer" (1.49.0), which the
-- check left out, so turning off clients' answers failed.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'client_answer', 'ai_limit', 'stale_records']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(array_remove(muted_kinds, 'stale_records'), 'client_answer');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'ai_limit']);
