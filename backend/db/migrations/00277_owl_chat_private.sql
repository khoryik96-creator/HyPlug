-- +goose Up
-- Owl's chats (1.163.0) are each person's own, and the database says so: a
-- chat message is seen only by the person who asked it (and the workers,
-- which save its answer and delete it after 30 days), never by anyone else in
-- the agency, whatever their role. Other answers keep their rules.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE POLICY own_chat ON assistant_answer AS RESTRICTIVE
  USING (subject_type <> 'chat' OR user_id = app_current_user() OR app_current_user() = 'system')
  WITH CHECK (subject_type <> 'chat' OR user_id = app_current_user() OR app_current_user() = 'system');

-- +goose Down
DROP POLICY IF EXISTS own_chat ON assistant_answer;
