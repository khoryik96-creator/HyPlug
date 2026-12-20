-- cvformats module (1.238.0): a formatted CV the agency uploaded (a Word file
-- in its own format, not made by HyPlug) opens in the Word-like editor too.
-- The uploaded file stays as it was: the edit is saved beside it, as a new
-- formatted CV, recorded here with from_upload so it is still not taken for
-- one HyPlug made (never sent to clients as one; its next edits replace it,
-- as an edit of any formatted CV does).
--
-- As an upload stays in place, it can be opened again as soon as an edit of
-- it ends, which starts a new edit on its office_edit row: last_key,
-- last_state, last_saved_document_id and last_message keep how the edit
-- before it ended, so the browser still waiting on that edit (it asks by its
-- key) is shown its own outcome, never the new one's.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE formatted_cv ADD COLUMN from_upload boolean NOT NULL DEFAULT false;
ALTER TABLE office_edit
  ADD COLUMN last_key text,
  ADD COLUMN last_state text CHECK (last_state IN ('saved', 'unchanged', 'refused', 'failed')),
  ADD COLUMN last_saved_document_id text,
  ADD COLUMN last_message text CHECK (length(last_message) <= 500);

-- +goose Down
ALTER TABLE office_edit DROP COLUMN IF EXISTS last_message, DROP COLUMN IF EXISTS last_saved_document_id,
  DROP COLUMN IF EXISTS last_state, DROP COLUMN IF EXISTS last_key;
ALTER TABLE formatted_cv DROP COLUMN IF EXISTS from_upload;
