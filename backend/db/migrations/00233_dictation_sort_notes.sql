-- +goose Up
-- dictations (1.68.0): a note said aloud, or a call recorded into a note on
-- any record, is written as short notes (kind note); like a recorded call it
-- may hide up to 999 numbers from the AI, and not every one need come back.
ALTER TABLE dictation_sort DROP CONSTRAINT IF EXISTS dictation_sort_kind_check;
ALTER TABLE dictation_sort ADD CONSTRAINT dictation_sort_kind_check CHECK (kind IN ('notes', 'call', 'note'));
ALTER TABLE dictation_sort DROP CONSTRAINT IF EXISTS dictation_sort_amounts_check;
ALTER TABLE dictation_sort ADD CONSTRAINT dictation_sort_amounts_check
  CHECK (cardinality(amounts) <= CASE WHEN kind IN ('call', 'note') THEN 999 ELSE 500 END);

-- +goose Down
ALTER TABLE dictation_sort DROP CONSTRAINT IF EXISTS dictation_sort_amounts_check;
ALTER TABLE dictation_sort ADD CONSTRAINT dictation_sort_amounts_check
  CHECK (cardinality(amounts) <= CASE WHEN kind = 'call' THEN 999 ELSE 500 END) NOT VALID;
ALTER TABLE dictation_sort DROP CONSTRAINT IF EXISTS dictation_sort_kind_check;
ALTER TABLE dictation_sort ADD CONSTRAINT dictation_sort_kind_check CHECK (kind IN ('notes', 'call')) NOT VALID;
