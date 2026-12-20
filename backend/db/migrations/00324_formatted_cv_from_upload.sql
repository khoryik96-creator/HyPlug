-- cvformats module (1.238.0): a formatted CV the agency uploaded (a Word file
-- in its own format, not made by HyPlug) opens in the Word-like editor too.
-- The uploaded file stays as it was: the edit is saved beside it, as a new
-- formatted CV, recorded here with from_upload so it is still not taken for
-- one HyPlug made (never sent to clients as one; its next edits replace it,
-- as an edit of any formatted CV does).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE formatted_cv ADD COLUMN from_upload boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE formatted_cv DROP COLUMN IF EXISTS from_upload;
