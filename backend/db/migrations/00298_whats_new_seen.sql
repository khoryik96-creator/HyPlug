-- identity: the newest HyPlug version whose What's new each person has seen
-- (the panel after an update, closed, or the full list opened). NULL until
-- then. Only version numbers (digits and two dots), so the query that keeps
-- the newer of two can compare them as numbers. user_preference already has
-- row-level security (each person their own row). Committed migrations are
-- never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE user_preference ADD COLUMN whats_new_seen text
  CHECK (whats_new_seen ~ '^[0-9]{1,4}\.[0-9]{1,5}\.[0-9]{1,6}$');

-- +goose Down
ALTER TABLE user_preference DROP COLUMN IF EXISTS whats_new_seen;
