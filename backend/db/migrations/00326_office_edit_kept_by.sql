-- cvformats module (1.240.1): who made the changes of an edit kept unsaved
-- (kept_by: the person the editor says changed it last, else the one who
-- opened it), and whether that person opened the current edit
-- (kept_by_opened). A kept edit closed unchanged is saved only when they
-- did: someone who opens the CV only to read it never saves another
-- person's kept changes, nor is named as their editor. NULL for an edit
-- kept before: whose it is is not known, so it is saved only with a change.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE office_edit
  ADD COLUMN kept_by text,
  ADD COLUMN kept_by_opened boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE office_edit DROP COLUMN IF EXISTS kept_by_opened, DROP COLUMN IF EXISTS kept_by;
