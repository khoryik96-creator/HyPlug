-- +goose Up
-- Review of 1.76.0 to 1.78.0.
--
-- What a formatted CV says (studio_cv.content, the page editor's) and an edit
-- kept from the Word-like editor (office_edit.kept_docx) are the candidate's
-- CV: they go when the candidate is deleted for good (the Bin emptied, or
-- erased on request) and when the CV itself is. Rows already pointing at
-- something gone are removed first (formatted_cv did the same, 00171).
--
-- office_edit also says when an edit is being saved (saving: a new edit waits
-- for it), which edit was saved (saved_key: the same answer twice is saved
-- once, another edit never taken for it), and whether the CV has the salary:
-- an edit kept of one is for those who may see salaries only, in the database
-- too.
-- Committed migrations are never edited (CI enforces this): add a new file.
DELETE FROM office_edit e WHERE NOT EXISTS (SELECT 1 FROM document d WHERE d.id = e.document_id)
  OR NOT EXISTS (SELECT 1 FROM candidate c WHERE c.tenant_id = e.tenant_id AND c.id = e.candidate_id);
DELETE FROM studio_cv s WHERE NOT EXISTS (SELECT 1 FROM candidate c WHERE c.tenant_id = s.tenant_id AND c.id = s.candidate_id);
UPDATE studio_cv s SET document_id = NULL, content = NULL, draft = NULL, draft_levels = NULL, draft_since = NULL, draft_error = NULL
WHERE s.document_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM document d WHERE d.id = s.document_id);

-- A run whose formatted CV is gone (deleted for good, or replaced by an edit in
-- the Word-like editor) keeps no copy of what it said.
-- +goose StatementBegin
CREATE FUNCTION studio_cv_forget_content() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.document_id IS NULL AND OLD.document_id IS NOT NULL THEN
    NEW.content := NULL;
    NEW.draft := NULL;
    NEW.draft_levels := NULL;
    NEW.draft_since := NULL;
    NEW.draft_error := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER studio_cv_forget_content BEFORE UPDATE OF document_id ON studio_cv
  FOR EACH ROW EXECUTE FUNCTION studio_cv_forget_content();

ALTER TABLE studio_cv
  ADD CONSTRAINT studio_cv_candidate_fk FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT studio_cv_document_fk FOREIGN KEY (document_id) REFERENCES document (id) ON DELETE SET NULL;

ALTER TABLE office_edit DROP CONSTRAINT office_edit_state_check;
ALTER TABLE office_edit
  ADD CONSTRAINT office_edit_state_check CHECK (state IN ('open', 'saving', 'saved', 'unchanged', 'refused', 'failed')),
  ADD COLUMN saved_key text,
  ADD COLUMN include_salary boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT office_edit_document_fk FOREIGN KEY (document_id) REFERENCES document (id) ON DELETE CASCADE,
  ADD CONSTRAINT office_edit_candidate_fk FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE;
UPDATE office_edit e SET include_salary = f.include_salary FROM formatted_cv f WHERE f.tenant_id = e.tenant_id AND f.document_id = e.document_id;
CREATE POLICY salary ON office_edit AS RESTRICTIVE FOR SELECT
  USING (NOT include_salary OR app_has_permission('candidates.compensation:read'));

-- +goose Down
DROP POLICY IF EXISTS salary ON office_edit;
ALTER TABLE office_edit DROP CONSTRAINT IF EXISTS office_edit_candidate_fk, DROP CONSTRAINT IF EXISTS office_edit_document_fk,
  DROP COLUMN IF EXISTS include_salary, DROP COLUMN IF EXISTS saved_key, DROP CONSTRAINT IF EXISTS office_edit_state_check;
ALTER TABLE office_edit ADD CONSTRAINT office_edit_state_check CHECK (state IN ('open', 'saved', 'unchanged', 'refused', 'failed'));
ALTER TABLE studio_cv DROP CONSTRAINT IF EXISTS studio_cv_document_fk, DROP CONSTRAINT IF EXISTS studio_cv_candidate_fk;
DROP TRIGGER IF EXISTS studio_cv_forget_content ON studio_cv;
DROP FUNCTION IF EXISTS studio_cv_forget_content();
