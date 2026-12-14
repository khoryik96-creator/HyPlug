-- jobadder module (review of 1.196.0): opening a JobAdder archive person's
-- page with their pay counts in the log of who was shown a salary
-- (jobadder: the line's candidate_id holds the archive person's id, jap_...).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE salary_view DROP CONSTRAINT salary_view_kind_check;
ALTER TABLE salary_view ADD CONSTRAINT salary_view_kind_check CHECK (kind IN ('candidate', 'candidate_list', 'export',
  'email_fields', 'email_sent', 'email_read', 'cv', 'screening', 'offer', 'placement', 'client_link', 'jobadder'));

-- +goose Down
DELETE FROM salary_view WHERE kind = 'jobadder';
ALTER TABLE salary_view DROP CONSTRAINT salary_view_kind_check;
ALTER TABLE salary_view ADD CONSTRAINT salary_view_kind_check CHECK (kind IN ('candidate', 'candidate_list', 'export',
  'email_fields', 'email_sent', 'email_read', 'cv', 'screening', 'offer', 'placement', 'client_link'));
