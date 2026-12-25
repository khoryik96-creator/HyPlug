-- +goose Up
-- matching (1.272.0): what possible candidates learned from the AI's scores.
-- Once a week each company's AI scope checks teach a weight for each number
-- a candidate is already compared by, so those the AI has not read come in
-- the order it would likely score them. Only numbers and counts: nobody's
-- name, words or score. It learns from the AI's scores alone, never from
-- what the team decides.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE match_learning (
  tenant_id  text PRIMARY KEY REFERENCES tenant (id),
  active     boolean NOT NULL DEFAULT false,                          -- in use: enough scores, and it beat the fixed rules
  readings   integer NOT NULL DEFAULT 0 CHECK (readings >= 0),        -- the AI scores learned from,
  jobs       integer NOT NULL DEFAULT 0 CHECK (jobs >= 0),            -- ... and of how many jobs
  agreement  real NOT NULL DEFAULT 0 CHECK (agreement BETWEEN 0 AND 1),  -- two people the AI scored apart, in its order (on jobs left out),
  before     real NOT NULL DEFAULT 0 CHECK (before BETWEEN 0 AND 1),     -- ... and by the fixed rules
  off_by     real NOT NULL DEFAULT 0 CHECK (off_by >= 0),             -- points an expected score was from the AI's, on average
  space      text NOT NULL DEFAULT '' CHECK (length(space) <= 200),   -- the meaning model the numbers came from: another's are on another scale
  learned    jsonb,                                                   -- the weights (null: nothing learned yet)
  learned_at timestamptz,
  waits      smallint NOT NULL DEFAULT 0 CHECK (waits >= 0),          -- times it waited for jobs to be read by meaning
  due_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT active OR learned IS NOT NULL)
);

ALTER TABLE match_learning ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_learning
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE IF EXISTS match_learning;
