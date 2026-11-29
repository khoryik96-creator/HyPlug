-- +goose Up
-- dictations (1.66.0): a recorded call cannot be sorted in parts, so it may
-- hide up to 999 numbers from the AI (the placeholders go to ⟨999⟩); a
-- person's own notes stay at 500.
ALTER TABLE dictation_sort DROP CONSTRAINT IF EXISTS dictation_sort_amounts_check;
ALTER TABLE dictation_sort ADD CONSTRAINT dictation_sort_amounts_check
  CHECK (cardinality(amounts) <= CASE WHEN kind = 'call' THEN 999 ELSE 500 END);

-- +goose Down
ALTER TABLE dictation_sort DROP CONSTRAINT IF EXISTS dictation_sort_amounts_check;
ALTER TABLE dictation_sort ADD CONSTRAINT dictation_sort_amounts_check CHECK (cardinality(amounts) <= 500) NOT VALID;
