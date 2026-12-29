-- +goose Up
-- job_shared_file (1.295.1): a private link to a job's JD opens for at least 90
-- days after it was made or last opened (14 days after it was made, before).
-- The links already sent get the same, so those that ended after 14 days open
-- again: the same link is in the candidates' chats, and in WhatsApp templates
-- saved with it.
UPDATE job_shared_file SET expires_at = greatest(expires_at, coalesce(last_opened_at, created_at) + interval '90 days');

-- +goose Down
-- Nothing to undo: a link's earlier end is not kept, and every end is a valid one.
SELECT 1;
