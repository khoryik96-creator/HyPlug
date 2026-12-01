-- +goose Up
-- A candidate found by their LinkedIn profile, however its address is
-- written (the list's linkedin filter: importing a profile from a pasted
-- LinkedIn link first looks for them), as contacts (00160) and companies
-- (00163) already are.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE INDEX candidate_linkedin_key_idx ON candidate (tenant_id, lower(rtrim(linkedin_url, '/'))) WHERE linkedin_url IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS candidate_linkedin_key_idx;
