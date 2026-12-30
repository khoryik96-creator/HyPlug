-- +goose Up
-- candidate, contact: found by their whole name (1.306.1). Bola looks for each
-- name that a text may hold, hundreds of them at once (CandidateIDsOfNames,
-- ContactIDsOfNames). The index of parts of names can answer too, but for each
-- name it reads through all that was added since its last tidying: seconds a
-- text while many people are being brought in.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE INDEX candidate_whole_name_idx ON candidate (tenant_id, name_text);
CREATE INDEX contact_whole_name_idx ON contact (tenant_id, name_text);

-- +goose Down
DROP INDEX IF EXISTS contact_whole_name_idx;
DROP INDEX IF EXISTS candidate_whole_name_idx;
