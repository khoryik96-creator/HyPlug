-- emails: an email template is the company's or one person's own (the owner:
-- "user shud be able to see their own templates only unless its company
-- templates created in settings", 1.269.0). owned_by says whose it is: empty,
-- everyone's in the company; else that person's, and the database shows it to
-- nobody else (own_or_company), owners and admins included.
-- Names are unique among the company's, and among each person's own: someone
-- may keep their own "Interview invitation" beside the company's, and a name
-- refused as taken tells nothing about a colleague's.
-- What was saved before: the starters, those an owner or admin added, and
-- those someone other than their maker has changed stay the company's; the
-- rest go to who made them. One whose maker has left (or is no longer known)
-- stays the company's, or nobody would ever see it again. None is deleted,
-- copied or reworded; in Settings, Email templates, those who change the
-- company's can make one theirs, or everyone's.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- IF NOT EXISTS and IF EXISTS: Down keeps the column and the index.
ALTER TABLE email_template ADD COLUMN IF NOT EXISTS owned_by text;

UPDATE email_template t SET owned_by = t.created_by
FROM app_user u
WHERE t.owned_by IS NULL
  AND u.tenant_id = t.tenant_id AND u.id = t.created_by AND u.active AND u.role NOT IN ('owner', 'admin')
  AND EXISTS (SELECT 1 FROM audit_log a
    WHERE a.tenant_id = t.tenant_id AND a.entity_type = 'email_template' AND a.entity_id = t.id AND a.action = 'email_template.created')
  AND NOT EXISTS (SELECT 1 FROM audit_log a
    WHERE a.tenant_id = t.tenant_id AND a.entity_type = 'email_template' AND a.entity_id = t.id AND a.action = 'email_template.updated'
      AND a.actor_id <> t.created_by);

DROP INDEX email_template_name_idx;
CREATE UNIQUE INDEX email_template_name_idx ON email_template (tenant_id, coalesce(owned_by, ''), lower(name));

CREATE POLICY own_or_company ON email_template AS RESTRICTIVE
  USING (owned_by IS NULL OR owned_by = app_current_user())
  WITH CHECK (owned_by IS NULL OR owned_by = app_current_user());

-- +goose Down
-- Everyone's templates are the whole company's again. Whose each one was is
-- kept, for updating again; the name index stays as above: once two people use
-- one name it cannot be unique in the company, and none is deleted.
DROP POLICY IF EXISTS own_or_company ON email_template;
