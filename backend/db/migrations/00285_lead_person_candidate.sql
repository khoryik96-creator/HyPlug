-- leads module (review of 1.171.0): a lead's candidates go with the
-- candidate. Deleting a candidate for good deletes what was kept of them on
-- leads (it holds the part of their CV that matched), as Lead finder's
-- tables do; and the database shows each person only the candidates they
-- may see (a restrictive candidate_scope policy, as on job_lead_match).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
WITH gone AS (
  DELETE FROM lead_person p
   WHERE NOT EXISTS (SELECT 1 FROM candidate c WHERE c.tenant_id = p.tenant_id AND c.id = p.candidate_id)
  RETURNING p.lead_id
)
UPDATE job_lead SET people_at = NULL WHERE id IN (SELECT lead_id FROM gone); -- found again when next shown
ALTER TABLE lead_person
  ADD FOREIGN KEY (tenant_id, candidate_id) REFERENCES candidate (tenant_id, id) ON DELETE CASCADE;
CREATE INDEX lead_person_candidate_idx ON lead_person (tenant_id, candidate_id);
CREATE POLICY candidate_scope ON lead_person AS RESTRICTIVE FOR SELECT USING (app_sees_candidate(candidate_id));

-- +goose Down
DROP POLICY candidate_scope ON lead_person;
DROP INDEX lead_person_candidate_idx;
ALTER TABLE lead_person DROP CONSTRAINT lead_person_tenant_id_candidate_id_fkey;
