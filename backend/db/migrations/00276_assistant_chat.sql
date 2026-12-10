-- +goose Up
-- Owl (1.162.0): the recruiter's own chat with the AI, in the LinkedIn
-- companion's side panel, kept as their assistant answers about "chat" (its
-- subject_id is their own user id: only they ever see it, as every answer).
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_subject_type_check;
ALTER TABLE assistant_answer ADD CONSTRAINT assistant_answer_subject_type_check
  CHECK (subject_type IN ('candidate', 'job', 'application', 'chat'));

-- +goose Down
DELETE FROM assistant_answer WHERE subject_type = 'chat';
ALTER TABLE assistant_answer DROP CONSTRAINT assistant_answer_subject_type_check;
ALTER TABLE assistant_answer ADD CONSTRAINT assistant_answer_subject_type_check
  CHECK (subject_type IN ('candidate', 'job', 'application'));
