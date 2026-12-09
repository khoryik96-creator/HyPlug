-- +goose Up
-- A reference check recorded from a file (1.157.0): the referee's letter,
-- form or email is kept on the candidate's CV and files as a document of
-- source 'reference', and its reference check note (always sensitive) links
-- to it (note_file). A reference file is never a CV: it is not searched as
-- one (cv_search), and only those who may read sensitive notes see it, open
-- it, change it or delete it, as for its note: the database refuses it to
-- anyone else, not only the screens.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE document DROP CONSTRAINT document_source_check;
ALTER TABLE document ADD CONSTRAINT document_source_check
  CHECK (source IN ('jobstreet', 'linkedin', 'original', 'formatted', 'other', 'reference'));

CREATE POLICY reference_sensitive ON document AS RESTRICTIVE
  USING (source <> 'reference' OR app_has_permission('notes.sensitive:read'))
  WITH CHECK (source <> 'reference' OR app_has_permission('notes.sensitive:read'));

-- Searching CVs' words leaves reference files out, as formatted CVs.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cv_search_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM cv_search WHERE document_id = NEW.id;
  IF NEW.binned_at IS NULL AND NEW.source NOT IN ('formatted', 'reference')
     AND NEW.status = 'extracted' AND NEW.extracted_text IS NOT NULL THEN
    INSERT INTO cv_search (document_id, tenant_id, candidate_id, terms)
    VALUES (NEW.id, NEW.tenant_id, NEW.candidate_id, to_tsvector('english', NEW.extracted_text));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

-- Merging two candidates moves the duplicate's reference files too, even
-- when the person merging may not see them (as its sensitive notes, 00232):
-- otherwise they were deleted with the duplicate. Only with the permission
-- to merge.
-- +goose StatementBegin
CREATE FUNCTION app_move_candidate_reference_files(p_from text, p_to text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT app_has_permission('candidates:merge') THEN
    RAISE EXCEPTION 'not allowed to merge candidates' USING ERRCODE = '42501';
  END IF;
  UPDATE document SET candidate_id = p_to
  WHERE tenant_id = app_current_tenant() AND candidate_id = p_from AND source = 'reference';
END $$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_move_candidate_reference_files(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_move_candidate_reference_files(text, text) TO hiringplug_app;

-- The file a reference check note was recorded from. It shows only with its
-- note (a sensitive note hides it), and goes with it. The document may be
-- deleted or binned from CV and files on its own: the note then shows the
-- file as removed (the link is kept by id, not by a foreign key, so deleting
-- the file never touches the note).
CREATE TABLE note_file (
  tenant_id   text NOT NULL REFERENCES tenant (id),
  note_id     text PRIMARY KEY REFERENCES note (id) ON DELETE CASCADE,
  document_id text NOT NULL CHECK (document_id ~ '^doc_[0-9a-hjkmnp-tv-z]{26}$'),
  file_name   text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX note_file_document_idx ON note_file (tenant_id, document_id);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE note_file ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_file
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON note_file AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));

-- +goose Down
DROP TABLE IF EXISTS note_file;
DROP FUNCTION IF EXISTS app_move_candidate_reference_files(text, text);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cv_search_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM cv_search WHERE document_id = NEW.id;
  IF NEW.binned_at IS NULL AND NEW.source <> 'formatted'
     AND NEW.status = 'extracted' AND NEW.extracted_text IS NOT NULL THEN
    INSERT INTO cv_search (document_id, tenant_id, candidate_id, terms)
    VALUES (NEW.id, NEW.tenant_id, NEW.candidate_id, to_tsvector('english', NEW.extracted_text));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
DROP POLICY IF EXISTS reference_sensitive ON document;
DELETE FROM document WHERE source = 'reference';
ALTER TABLE document DROP CONSTRAINT document_source_check;
ALTER TABLE document ADD CONSTRAINT document_source_check
  CHECK (source IN ('jobstreet', 'linkedin', 'original', 'formatted', 'other'));
