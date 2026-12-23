-- candidates and settings modules: an update call with a candidate takes the
-- notice period and the salary as a screening call does (1.257.0), so it is
-- kept beside the screening calls, told apart by its kind. Those already kept
-- are screening calls. The call form's own "Availability and notice" section
-- goes, as the notice period has its buttons there: an agency that saved its
-- own list keeps it as a hidden choice, and one it gave another name stays
-- as it is.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE screening_call ADD COLUMN kind text NOT NULL DEFAULT 'screening' CHECK (kind IN ('screening', 'update_call'));
UPDATE field_option SET hidden = true
WHERE list = 'candidate_update_call' AND key = 'availability' AND label = 'Availability and notice';

-- +goose Down
UPDATE field_option SET hidden = false
WHERE list = 'candidate_update_call' AND key = 'availability' AND label = 'Availability and notice';
ALTER TABLE screening_call DROP COLUMN kind;
