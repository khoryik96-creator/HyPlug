-- assistant_lesson: Bola learns (1.243.0). A recruiter's thumbs up or down on
-- one of their own chat answers (Bola and Owl), with an optional short
-- correction. The agency's lessons are given to the AI with later questions
-- close in meaning, as data that cannot change its rules.
-- Everything here was cleaned by the app before it was kept: candidates as
-- "a candidate" (never names or the chat's labels), no contact details, no
-- amounts or percentages. question: the question as the AI saw it; answer:
-- an excerpt of the answer given; correction: what the recruiter said Bola
-- should have said. answer_id is the chat answer it was given on (no foreign
-- key: a chat answer is deleted after 30 days, the lesson stays until the
-- giver takes it back or the owner deletes it in Settings › Bola).
-- A company's lessons are its own (tenant_isolation): another agency's never
-- reach it. Only the giver writes theirs; the giver, or who may manage
-- lessons (the owner), deletes one.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE assistant_lesson (
  id         text PRIMARY KEY DEFAULT new_id('lsn') CHECK (id ~ '^lsn_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id  text NOT NULL REFERENCES tenant (id),
  user_id    text NOT NULL,
  answer_id  text NOT NULL CHECK (answer_id ~ '^ask_[0-9a-hjkmnp-tv-z]{26}$'),
  rating     text NOT NULL CHECK (rating IN ('up', 'down')),
  question   text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 600),
  answer     text NOT NULL DEFAULT '' CHECK (char_length(answer) <= 600),
  correction text CHECK (correction IS NULL OR char_length(correction) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, answer_id)
);
CREATE INDEX assistant_lesson_newest_idx ON assistant_lesson (tenant_id, rating, updated_at DESC);

ALTER TABLE assistant_lesson ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON assistant_lesson
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY own_lesson_insert ON assistant_lesson AS RESTRICTIVE FOR INSERT
  WITH CHECK (user_id = app_current_user());
CREATE POLICY own_lesson_update ON assistant_lesson AS RESTRICTIVE FOR UPDATE
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());
CREATE POLICY lesson_delete ON assistant_lesson AS RESTRICTIVE FOR DELETE
  USING (user_id = app_current_user() OR app_has_permission('assistant.lessons:manage'));

-- +goose Down
DROP TABLE IF EXISTS assistant_lesson;
