-- +goose Up
-- Outlook mail search (1.208.0). A search is asked of Microsoft itself; mail
-- it finds that HyPlug's copy did not have (older than the 90 days the sync
-- keeps) is kept like synced mail (never its text) so it opens, marked with
-- when a search last found it. Such mail shows in searches, its thread and a
-- profile's mail, never in a folder's list or unread count (the sync does not
-- follow mail that old, so it could go stale there); it is let go a week after
-- a search last found it. Mail the sync covers has none (it clears it).
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE email_outlook_message ADD COLUMN search_hit_at timestamptz;
CREATE INDEX email_outlook_search_hits ON email_outlook_message (mailbox_id, search_hit_at) WHERE search_hit_at IS NOT NULL;

-- +goose Down
DROP INDEX email_outlook_search_hits;
ALTER TABLE email_outlook_message DROP COLUMN search_hit_at;
