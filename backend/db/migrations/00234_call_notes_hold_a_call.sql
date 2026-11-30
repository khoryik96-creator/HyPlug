-- +goose Up
-- notes (1.68.0): a note of kind call may hold a call recorded into it (both
-- sides, up to an hour) when the AI cannot write it shorter: 100,000
-- characters, as a kept call; other notes stay at 10,000.
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100200 WHEN kind = 'call' THEN 100000 ELSE 10000 END);

-- +goose Down
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100200 ELSE 10000 END) NOT VALID;
