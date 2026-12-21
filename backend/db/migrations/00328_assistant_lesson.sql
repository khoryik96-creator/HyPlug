-- assistant_lesson: Bola learns (1.244.0). A recruiter's thumbs up or down on
-- one of their own chat answers (Bola and Owl), with an optional short
-- correction. A correction is given to the AI with later questions close in
-- meaning, as data that cannot change its rules nor be taken as a fact: at
-- once for the giver's own questions, for colleagues' only once the owner
-- approved it (approved_at, Settings › Bola). None older than 180 days is used.
-- Everything here was cleaned by the app before it was kept: people as "a
-- candidate" or "someone", companies as "a client" (never names or the chat's
-- labels), no contact details, no numbers. question: the question as the AI
-- saw it; correction: what the recruiter said Bola should have said. The
-- answer itself is never kept. answer_id is the chat answer it was given on
-- (no foreign key: a chat answer is deleted after 30 days).
-- A company's lessons are its own (tenant_isolation): another agency's never
-- reach it. One not yet approved is seen only by its giver and by who may
-- manage lessons (the owner). Only the giver writes theirs (a change asks for
-- approval again); who may manage lessons approves; the giver or they delete.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE assistant_lesson (
  id          text PRIMARY KEY DEFAULT new_id('lsn') CHECK (id ~ '^lsn_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id   text NOT NULL REFERENCES tenant (id),
  user_id     text NOT NULL,
  answer_id   text NOT NULL CHECK (answer_id ~ '^ask_[0-9a-hjkmnp-tv-z]{26}$'),
  rating      text NOT NULL CHECK (rating IN ('up', 'down')),
  question    text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 600),
  correction  text CHECK (correction IS NULL OR char_length(correction) BETWEEN 1 AND 300),
  approved_by text,
  approved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, answer_id),
  CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
  CHECK (approved_at IS NULL OR correction IS NOT NULL)
);
CREATE INDEX assistant_lesson_newest_idx ON assistant_lesson (tenant_id, updated_at DESC);

ALTER TABLE assistant_lesson ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON assistant_lesson
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY lesson_read ON assistant_lesson AS RESTRICTIVE FOR SELECT
  USING (approved_at IS NOT NULL OR user_id = app_current_user() OR app_has_permission('assistant.lessons:manage'));
CREATE POLICY own_lesson_insert ON assistant_lesson AS RESTRICTIVE FOR INSERT
  WITH CHECK (user_id = app_current_user() AND approved_at IS NULL);
CREATE POLICY lesson_update ON assistant_lesson AS RESTRICTIVE FOR UPDATE
  USING (user_id = app_current_user() OR app_has_permission('assistant.lessons:manage'))
  WITH CHECK (user_id = app_current_user() OR app_has_permission('assistant.lessons:manage'));
CREATE POLICY lesson_delete ON assistant_lesson AS RESTRICTIVE FOR DELETE
  USING (user_id = app_current_user() OR app_has_permission('assistant.lessons:manage'));

-- Approval stays the owner's and follows what was approved: only who may
-- manage lessons approves one (approved_at or approved_by); a changed
-- question, correction or rating asks for it again.
-- +goose StatementBegin
CREATE FUNCTION assistant_lesson_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.question IS DISTINCT FROM OLD.question OR NEW.correction IS DISTINCT FROM OLD.correction
      OR NEW.rating IS DISTINCT FROM OLD.rating THEN
    NEW.approved_at := NULL;
    NEW.approved_by := NULL;
  ELSIF (NEW.approved_at IS DISTINCT FROM OLD.approved_at OR NEW.approved_by IS DISTINCT FROM OLD.approved_by)
      AND NOT app_has_permission('assistant.lessons:manage') THEN
    RAISE EXCEPTION 'only the agency owner approves what Bola learned';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER assistant_lesson_approval BEFORE UPDATE ON assistant_lesson
  FOR EACH ROW EXECUTE FUNCTION assistant_lesson_approval();

-- +goose Down
DROP TABLE IF EXISTS assistant_lesson;
DROP FUNCTION IF EXISTS assistant_lesson_approval();
