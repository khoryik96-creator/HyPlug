-- assistant_answer: what Bola offers to do for a candidate in a chat answer
-- (1.232.0): a note, a reminder or a stage move, each with the candidate's
-- id. Nothing is done until the recruiter confirms it in the app, through
-- the notes and pipeline endpoints. The note texts are the AI's words about
-- a candidate, kept with the answer for its 30 days (as the answer is).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE assistant_answer ADD COLUMN actions jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) <= 5);

-- +goose Down
ALTER TABLE assistant_answer DROP COLUMN actions;
