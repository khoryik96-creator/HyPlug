-- +goose Up
-- matching (1.273.0): possible candidates remember what the AI said on other
-- jobs. For each job the AI scored people for, what its scores said beyond
-- the numbers they are compared by: the job as the meaning model reads it,
-- the direction among the model's numbers its favourites lie in, and what
-- each person scored there adds for them on a job like it (above: how far
-- above their numbers the AI scored them). Numbers and ids only: no name,
-- word or score. Made anew at each learning, every night, from the AI's
-- scores as they are then, so who withdrew consent or is gone is gone here
-- too. Learned from the AI's scores alone, never from what the team decides.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE match_memory (
  tenant_id text NOT NULL REFERENCES tenant (id),
  job_id    text NOT NULL CHECK (length(job_id) <= 40),
  whole     real[] NOT NULL,
  taste     real[] NOT NULL,
  people    text[] NOT NULL,
  points    real[] NOT NULL,
  above     real[] NOT NULL,
  PRIMARY KEY (tenant_id, job_id),
  CHECK (cardinality(whole) = cardinality(taste)),
  CHECK (cardinality(people) = cardinality(points) AND cardinality(people) = cardinality(above))
);

ALTER TABLE match_memory ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_memory
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- Learned again within the hour, with the memory (it was once a week).
UPDATE match_learning SET due_at = now();

-- +goose Down
DROP TABLE IF EXISTS match_memory;
