-- +goose Up
-- notes (1.66.0): a recorded call kept whole, beside the call's own note.
-- A transcript holds both sides of the call, salary talk included, so it is
-- always sensitive; it may be longer than other notes (an hour's call is
-- about 60,000 characters).
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_kind_check;
ALTER TABLE note ADD CONSTRAINT note_kind_check
  CHECK (kind IN ('general', 'screening', 'interview', 'call', 'reference', 'whatsapp', 'transcript'));
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check
  CHECK (length(btrim(body)) BETWEEN 1 AND CASE WHEN kind = 'transcript' THEN 100000 ELSE 10000 END);
ALTER TABLE note ADD CONSTRAINT note_transcript_sensitive_check CHECK (kind <> 'transcript' OR sensitive);

-- +goose Down
-- Transcripts are kept, as sensitive call notes; the old length limit holds
-- for new notes only (NOT VALID), so a long transcript is not lost.
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_transcript_sensitive_check;
UPDATE note SET kind = 'call' WHERE kind = 'transcript';
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_kind_check;
ALTER TABLE note ADD CONSTRAINT note_kind_check
  CHECK (kind IN ('general', 'screening', 'interview', 'call', 'reference', 'whatsapp'));
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_body_check;
ALTER TABLE note ADD CONSTRAINT note_body_check CHECK (length(btrim(body)) BETWEEN 1 AND 10000) NOT VALID;
