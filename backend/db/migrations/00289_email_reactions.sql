-- emails module (1.182.0): reactions to emails, as Outlook has (like, heart,
-- celebrate, laugh, surprised, sad). An email is known by its Message-ID,
-- which every copy of it has: whoever at the company got the same email sees
-- who reacted and how, in HyPlug (Outlook's own reactions are not given to
-- other apps). The name is kept as it was when they reacted.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE email_reaction (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  message_key  text NOT NULL CHECK (length(message_key) BETWEEN 3 AND 500),
  user_id      text NOT NULL,
  user_name    text NOT NULL CHECK (length(user_name) <= 200),
  reaction     text NOT NULL CHECK (reaction IN ('like', 'heart', 'celebrate', 'laugh', 'surprised', 'sad')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, message_key, user_id, reaction)
);
ALTER TABLE email_reaction ENABLE ROW LEVEL SECURITY;
-- Everyone at the company who may use email sees them; each adds and takes away only their own.
CREATE POLICY tenant_isolation ON email_reaction
  USING (tenant_id = app_current_tenant() AND app_has_permission('emails:send'))
  WITH CHECK (tenant_id = app_current_tenant() AND user_id = app_current_user() AND app_has_permission('emails:send'));

-- +goose Down
DROP TABLE IF EXISTS email_reaction;
