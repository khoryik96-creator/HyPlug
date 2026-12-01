-- +goose Up
-- A PDF of a Word attachment of an Outlook email or draft, made when someone
-- opens it to preview it, as Outlook previews attachments. Each person's own,
-- like their mailbox index; kept a day (email.attachment_pdfs_expire), and
-- forgotten at once when Outlook sync is turned off or the mailbox changes
-- (outlook_previews.go). source_key is the copy of
-- the attachment the AI worker reads, until its PDF is made.
CREATE TABLE email_outlook_preview (
 id text PRIMARY KEY DEFAULT new_id('omp'),
 tenant_id text NOT NULL DEFAULT app_current_tenant(),
 user_id text NOT NULL DEFAULT app_current_user(),
 message_id text NOT NULL,
 attachment text NOT NULL,
 file_name text NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','ready','failed')),
 source_key text,
 pdf_key text,
 error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (tenant_id,user_id,message_id,attachment),
 FOREIGN KEY (tenant_id,user_id) REFERENCES app_user(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX email_outlook_preview_age ON email_outlook_preview(tenant_id,created_at);
ALTER TABLE email_outlook_preview ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_outlook_preview ON email_outlook_preview USING (
 tenant_id=app_current_tenant() AND app_has_permission('emails:send')
 AND (user_id=app_current_user() OR app_current_user()='system')
);

-- +goose Down
DROP TABLE email_outlook_preview;
