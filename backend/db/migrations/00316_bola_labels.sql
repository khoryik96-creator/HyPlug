-- assistant_answer: Bola reads HyPlug (1.215.0). people is who "Candidate n"
-- is in a chat answer: the n-th candidate id. The AI only ever sees the
-- labels; the reader sees the names (looked up as they may see them, so an
-- erased or hidden candidate shows as "a candidate"). Ids only, never names.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE assistant_answer ADD COLUMN people text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(people) <= 400);

-- +goose Down
ALTER TABLE assistant_answer DROP COLUMN people;
