-- emails: a WhatsApp template belongs to the person who saved it (the owner:
-- "can i only see templates i saved"). Only they see it, fill a message from
-- it, change it or delete it; nobody else in the company does, owners and
-- admins included, and the database says so (own_template), so someone else's
-- template is not found whatever asks for it.
-- Its name is unique among one's own, no longer in the company: two people may
-- use the same name, and a name refused as taken tells nothing about theirs.
-- Nothing saved is deleted, copied or changed: each template stays with who
-- made it (created_by), the first starters with whoever opened the list first.
-- Anyone with none gets starters of their own when they open their list.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE POLICY own_template ON whatsapp_template AS RESTRICTIVE
  USING (created_by = app_current_user()) WITH CHECK (created_by = app_current_user());

DROP INDEX whatsapp_template_name_idx;
CREATE UNIQUE INDEX whatsapp_template_name_idx ON whatsapp_template (tenant_id, created_by, lower(name));

-- +goose Down
-- Everyone's templates are the whole company's again, two with the same name
-- side by side. The name index stays as above (unique per person): once two
-- people use one name it cannot be unique in the company, and none is deleted.
DROP POLICY IF EXISTS own_template ON whatsapp_template;
