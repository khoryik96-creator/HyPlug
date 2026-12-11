-- leads module (1.171.0): the candidates who fit each lead's ad, found in
-- the background as the app (matching module: meaning and the ad's words)
-- and kept, so every lead shows them at once. Each viewer sees only those
-- they may see: the candidates module leaves out the others when naming them.
-- people_at: when they were last found; people_asked_at: when finding them
-- was last queued (not queued again while it runs).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE job_lead ADD COLUMN people_at timestamptz, ADD COLUMN people_asked_at timestamptz;

CREATE TABLE lead_person (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  lead_id      text NOT NULL REFERENCES job_lead (id) ON DELETE CASCADE,
  candidate_id text NOT NULL CHECK (candidate_id ~ '^cand_[0-9a-hjkmnp-tv-z]{26}$'),
  position     smallint NOT NULL CHECK (position BETWEEN 0 AND 49),
  why          jsonb,
  snippet      text CHECK (length(snippet) <= 1000),
  PRIMARY KEY (lead_id, candidate_id)
);
CREATE INDEX lead_person_order_idx ON lead_person (lead_id, position);
ALTER TABLE lead_person ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_people ON lead_person
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE lead_person;
ALTER TABLE job_lead DROP COLUMN people_asked_at, DROP COLUMN people_at;
