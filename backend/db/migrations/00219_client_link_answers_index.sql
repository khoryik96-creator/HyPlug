-- shortlists (1.62.1): the client's answers on the links someone sent (their
-- bell) are found by who made the link, not by reading every link.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE INDEX client_shortlist_creator_idx ON client_shortlist (tenant_id, created_by);

-- +goose Down
DROP INDEX IF EXISTS client_shortlist_creator_idx;
