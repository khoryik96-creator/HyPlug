-- +goose Up
-- Contacts and companies get an owner (1.157.0), like candidates: the user
-- they belong to, which every list can be filtered by. Those added before
-- belong to whoever added them, while that person is still a user of the
-- company; otherwise to nobody. An owner never limits who sees a contact or
-- a company (unlike candidates, whose roles may see only their own).
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE contact ADD COLUMN owner_id text CHECK (length(owner_id) <= 40);
UPDATE contact c SET owner_id = c.created_by
WHERE EXISTS (SELECT 1 FROM app_user u WHERE u.tenant_id = c.tenant_id AND u.id = c.created_by);
CREATE INDEX contact_owner_idx ON contact (tenant_id, owner_id);

ALTER TABLE company ADD COLUMN owner_id text CHECK (length(owner_id) <= 40);
UPDATE company c SET owner_id = c.created_by
WHERE EXISTS (SELECT 1 FROM app_user u WHERE u.tenant_id = c.tenant_id AND u.id = c.created_by);
CREATE INDEX company_owner_idx ON company (tenant_id, owner_id);

-- +goose Down
DROP INDEX IF EXISTS company_owner_idx;
ALTER TABLE company DROP COLUMN IF EXISTS owner_id;
DROP INDEX IF EXISTS contact_owner_idx;
ALTER TABLE contact DROP COLUMN IF EXISTS owner_id;
