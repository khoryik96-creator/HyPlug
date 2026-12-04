-- settings: an option an owner or admin deleted that comes with the app or
-- that records still have is kept, marked removed (1.128.0): not offered and
-- not in Settings, but the records that have it still show its name, and it
-- can be brought back.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE field_option ADD COLUMN removed boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE field_option DROP COLUMN removed;
