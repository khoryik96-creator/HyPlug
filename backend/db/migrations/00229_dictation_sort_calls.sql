-- +goose Up
-- dictations (1.66.0): a recorded call (both sides) is sorted into short
-- notes per section, so not every number in it comes back (the small talk's
-- are left out); the call itself is kept whole by the person, if they choose.
ALTER TABLE dictation_sort ADD COLUMN kind text NOT NULL DEFAULT 'notes' CHECK (kind IN ('notes', 'call'));

-- +goose Down
ALTER TABLE dictation_sort DROP COLUMN kind;
