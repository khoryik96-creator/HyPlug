-- +goose Up
-- note_mention (1.114.0): the teammates tagged with @ in a note. Each is told
-- in their bell (and the morning email, when they have it on). Only people
-- who may read the note can be tagged (the service checks this as them). A
-- tag shows only with its note: a sensitive note, or one on a candidate out of
-- the reader's scope, hides who was tagged in it too. It goes with its note.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE note_mention (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  note_id    text NOT NULL REFERENCES note (id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES app_user (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (note_id, user_id)
);
CREATE INDEX note_mention_user_idx ON note_mention (tenant_id, user_id, created_at DESC);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE note_mention ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_mention
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON note_mention AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));

-- notifications: "a note mentions you" can be turned off like the other kinds.
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records', 'mention']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(muted_kinds, 'mention');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'client_answer', 'ai_limit', 'stale_records']);
DROP TABLE IF EXISTS note_mention;
