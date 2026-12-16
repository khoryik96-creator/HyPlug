-- +goose Up
-- Outlook Refresh (1.209.2): when Microsoft asked HyPlug to wait (a 429, or a
-- 503 with Retry-After), until when. A Refresh clicked meanwhile does not ask
-- Microsoft sooner: the mailbox keeps saying when HyPlug carries on.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE email_outlook_sync ADD COLUMN retry_at timestamptz;

-- +goose Down
ALTER TABLE email_outlook_sync DROP COLUMN retry_at;
