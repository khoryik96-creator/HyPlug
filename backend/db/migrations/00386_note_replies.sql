-- +goose Up
-- note_reply (1.305.0): what colleagues answer under a note. A table of its
-- own, never rows of note: an answer between colleagues is no call and no
-- being in touch, so reports, Last contact and a record's count of notes must
-- not see it. It shows only with its note: a sensitive note, or one on a
-- candidate out of the reader's scope, hides its replies too. It goes with
-- its note.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE note_reply (
  id             text PRIMARY KEY DEFAULT new_id('nrep') CHECK (id ~ '^nrep_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id      text NOT NULL REFERENCES tenant (id),
  note_id        text NOT NULL REFERENCES note (id) ON DELETE CASCADE,
  body           text NOT NULL CONSTRAINT note_reply_body_check CHECK (char_length(body) BETWEEN 1 AND 10000),
  author_id      text NOT NULL,
  author_name    text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1,
  edited_at      timestamptz,
  edited_by      text,
  edited_by_name text,
  CONSTRAINT note_reply_edited_check CHECK ((edited_at IS NULL) = (edited_by IS NULL) AND (edited_by IS NULL) = (edited_by_name IS NULL))
);
CREATE INDEX note_reply_note_idx ON note_reply (tenant_id, note_id, created_at);

-- The teammates tagged with @ in a reply, as note_mention has them for a note:
-- each is told in their bell, by whoever tagged them.
CREATE TABLE note_reply_mention (
  tenant_id      text NOT NULL REFERENCES tenant (id),
  reply_id       text NOT NULL REFERENCES note_reply (id) ON DELETE CASCADE,
  user_id        text NOT NULL REFERENCES app_user (id),
  tagged_by      text NOT NULL,
  tagged_by_name text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (reply_id, user_id)
);
CREATE INDEX note_reply_mention_user_idx ON note_reply_mention (tenant_id, user_id, created_at DESC);

-- Who is told of a reply: whoever was in its note's conversation as it came,
-- written down then. Everyone's bell is read all day long, so each finds
-- their own here rather than among everybody's replies.
CREATE TABLE note_reply_told (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  reply_id   text NOT NULL REFERENCES note_reply (id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (reply_id, user_id)
);
CREATE INDEX note_reply_told_user_idx ON note_reply_told (tenant_id, user_id, created_at DESC);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE note_reply ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_reply
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON note_reply AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note n WHERE n.id = note_id));
ALTER TABLE note_reply_mention ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_reply_mention
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON note_reply_mention AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note_reply r WHERE r.id = reply_id));
ALTER TABLE note_reply_told ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_reply_told
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY note_visible ON note_reply_told AS RESTRICTIVE FOR SELECT
  USING (EXISTS (SELECT 1 FROM note_reply r WHERE r.id = reply_id));

-- notifications: "someone replied" can be turned off like the other kinds.
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'note_reply', 'blind_ad',
                              'ad_published', 'jobadder_brought', 'security', 'linkedin_fix']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(muted_kinds, 'note_reply');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published',
                              'jobadder_brought', 'security', 'linkedin_fix']);
DROP TABLE IF EXISTS note_reply_told;
DROP TABLE IF EXISTS note_reply_mention;
DROP TABLE IF EXISTS note_reply;
