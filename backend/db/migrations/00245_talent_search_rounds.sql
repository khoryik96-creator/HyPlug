-- +goose Up
-- matching (1.91.0): an AI candidate search ranks the next ones. Each next
-- round is its own talent_search (its own AI job and answer, as a scope
-- check's batches are); first_id says which search it continues (none: the
-- search itself). The API shows a search with its rounds as one shortlist.
ALTER TABLE talent_search ADD COLUMN first_id text CHECK (length(first_id) <= 40);
CREATE INDEX talent_search_first_idx ON talent_search (tenant_id, first_id, created_at) WHERE first_id IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS talent_search_first_idx;
ALTER TABLE talent_search DROP COLUMN IF EXISTS first_id;
