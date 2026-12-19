-- documents module (1.228.0): a recruiter tags a candidate's CVs. One CV is
-- the candidate's main CV (is_main), shown first and opened by default; at
-- most one a candidate, never a reference file nor one in the Bin. A CV can
-- be moved between the candidate's own and formatted (source); first_source
-- keeps what it was when added, the first time it is tagged otherwise (null:
-- never tagged), so a CV the candidate sent stays theirs to keep: tagged
-- formatted, it still cannot be deleted.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE document ADD COLUMN is_main boolean NOT NULL DEFAULT false,
  ADD COLUMN first_source text CHECK (first_source IN ('jobstreet', 'linkedin', 'original', 'formatted', 'other', 'reference'));
ALTER TABLE document ADD CONSTRAINT document_main_is_a_cv_in_use CHECK (NOT is_main OR (source <> 'reference' AND binned_at IS NULL));
CREATE UNIQUE INDEX document_one_main_idx ON document (tenant_id, candidate_id) WHERE is_main;

-- +goose Down
DROP INDEX IF EXISTS document_one_main_idx;
ALTER TABLE document DROP CONSTRAINT IF EXISTS document_main_is_a_cv_in_use;
ALTER TABLE document DROP COLUMN IF EXISTS first_source, DROP COLUMN IF EXISTS is_main;
