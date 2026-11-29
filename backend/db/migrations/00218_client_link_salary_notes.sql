-- shortlists (1.62.1): a note on a client link that holds the candidate's
-- salary (added with "Add a detail") says so, so only those who may see
-- salaries read it on the job's links; and sending one to a client counts as
-- a salary shown (client_link).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE client_shortlist_candidate ADD COLUMN note_has_salary boolean NOT NULL DEFAULT false;

ALTER TABLE salary_view DROP CONSTRAINT salary_view_kind_check;
ALTER TABLE salary_view ADD CONSTRAINT salary_view_kind_check CHECK (kind IN ('candidate', 'candidate_list', 'export',
  'email_fields', 'email_sent', 'email_read', 'cv', 'screening', 'offer', 'placement', 'client_link'));

-- +goose Down
DELETE FROM salary_view WHERE kind = 'client_link';
ALTER TABLE salary_view DROP CONSTRAINT salary_view_kind_check;
ALTER TABLE salary_view ADD CONSTRAINT salary_view_kind_check CHECK (kind IN ('candidate', 'candidate_list', 'export',
  'email_fields', 'email_sent', 'email_read', 'cv', 'screening', 'offer', 'placement'));
ALTER TABLE client_shortlist_candidate DROP COLUMN IF EXISTS note_has_salary;
