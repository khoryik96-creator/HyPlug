-- +goose Up
-- office_edit (1.78.0): a formatted CV opened in the Word-like editor
-- (ONLYOFFICE). One row per document, its latest edit: open while edited (the
-- editor knows it by doc_key, shared by everyone editing it at once); then
-- saved (saved_document_id replaced it), unchanged, refused (a blind CV that
-- would show the candidate: message says what) or failed. An edit not saved
-- is kept (kept_docx) and opened again in its place, to fix and save. The
-- browser asks the row until the edit is done.
CREATE TABLE office_edit (
  tenant_id         text NOT NULL REFERENCES tenant (id),
  document_id       text NOT NULL,
  candidate_id      text NOT NULL,
  opened_by         text NOT NULL,
  opened_at         timestamptz NOT NULL DEFAULT now(),
  doc_key           text NOT NULL CHECK (doc_key ~ '^[0-9A-Za-z._=-]{1,128}$'),
  state             text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'saved', 'unchanged', 'refused', 'failed')),
  saved_document_id text,
  message           text CHECK (length(message) <= 500),
  kept_docx         bytea CHECK (octet_length(kept_docx) <= 52428800),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, document_id)
);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE office_edit ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON office_edit
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY candidate_scope ON office_edit AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

-- +goose Down
DROP TABLE IF EXISTS office_edit;
