-- +goose Up
-- Outlook Refresh (1.211.1).
-- retry_at: when Microsoft asked HyPlug to wait (a 429, or a 503 with
-- Retry-After), until when. A Refresh clicked meanwhile does not ask
-- Microsoft sooner: the mailbox keeps saying when HyPlug carries on.
-- ran_at: when the sync last ran, whether it checked Outlook or failed: a
-- Refresh after a failed run waits 20 seconds from it.
-- asked_at: when a Refresh was clicked with this folder on screen, until the
-- folder is next checked: the run that answers it checks it right after the
-- Inbox.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE email_outlook_sync ADD COLUMN retry_at timestamptz, ADD COLUMN ran_at timestamptz;
ALTER TABLE email_outlook_folder ADD COLUMN asked_at timestamptz;

-- +goose Down
ALTER TABLE email_outlook_folder DROP COLUMN asked_at;
ALTER TABLE email_outlook_sync DROP COLUMN retry_at, DROP COLUMN ran_at;
