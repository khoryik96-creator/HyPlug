-- emails: the four starter templates are added once for a company, not each
-- time someone sees no template (1.270.1). Since 1.269.0 a colleague's own
-- templates are hidden, so an empty list no longer means the company has
-- none: the starters an admin had deleted came back for everyone when a new
-- recruiter opened the list. email_template_starters: the companies that have
-- had them, or have (or had) templates of their own.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE email_template_starters (
  tenant_id text PRIMARY KEY,
  added_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE email_template_starters ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON email_template_starters
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

INSERT INTO email_template_starters (tenant_id)
SELECT tenant_id FROM email_template
UNION
SELECT tenant_id FROM audit_log WHERE entity_type = 'email_template';

-- +goose Down
DROP TABLE IF EXISTS email_template_starters;
