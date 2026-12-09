-- +goose Up
-- job_lead_match grows by up to 60 rows a Lead finder run. Its candidate and
-- lead foreign keys cascade on delete, and a lead unsaved or an ignore taken
-- back for a candidate looks in all their runs: each needs an index that is
-- not partial, or deleting a candidate or a lead (and those changes) reads
-- every result the company has. The candidate's index serves its ignored and
-- saved lookups too, so the partial one on ignored results goes.
CREATE INDEX job_lead_match_candidate_lead_idx ON job_lead_match (tenant_id, candidate_id, lead_id);
CREATE INDEX job_lead_match_lead_idx ON job_lead_match (lead_id);
DROP INDEX job_lead_match_candidate_idx;

-- +goose Down
CREATE INDEX job_lead_match_candidate_idx ON job_lead_match (tenant_id, candidate_id) WHERE ignored_at IS NOT NULL;
DROP INDEX job_lead_match_lead_idx;
DROP INDEX job_lead_match_candidate_lead_idx;
