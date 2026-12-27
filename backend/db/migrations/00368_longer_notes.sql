-- +goose Up
-- notes: a note may hold 30,000 characters, and the line saying who made the
-- call and when (200): the notes of a long call, sorted from its parts, fill
-- 10,000 in 25 minutes, and a longer one's could not be saved. A plain call
-- note and a whole call kept stay as they were (00234).
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100200 WHEN kind = 'call' THEN 100000 ELSE 30200 END);

-- +goose Down
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100200 WHEN kind = 'call' THEN 100000 ELSE 10000 END) NOT VALID;
