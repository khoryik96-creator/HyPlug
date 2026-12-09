-- +goose Up
-- note edits (1.156.0): a saved note can be edited in place by its writer
-- (or an owner or admin): what was written, who is tagged, who joined. Its
-- kind, created_at, writer and record never change, so the dashboard's and
-- reports' counts (by created_at and kind) never move. version guards against
-- two people overwriting each other (CONFLICT_STALE_VERSION); edited_at and
-- edited_by say who last edited it ("Edited 9 Dec by Aisyah"). Row-level
-- security is unchanged: note_update (00012) already limits a sensitive note
-- to who may read it, and the select policies hide notes out of the editor's
-- scope.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE note
  ADD COLUMN version        integer NOT NULL DEFAULT 1,
  ADD COLUMN edited_at      timestamptz,
  ADD COLUMN edited_by      text,
  ADD COLUMN edited_by_name text,
  ADD CONSTRAINT note_edited_check CHECK ((edited_at IS NULL) = (edited_by IS NULL) AND (edited_by IS NULL) = (edited_by_name IS NULL));

-- +goose Down
ALTER TABLE note
  DROP CONSTRAINT IF EXISTS note_edited_check,
  DROP COLUMN IF EXISTS edited_by_name,
  DROP COLUMN IF EXISTS edited_by,
  DROP COLUMN IF EXISTS edited_at,
  DROP COLUMN IF EXISTS version;
