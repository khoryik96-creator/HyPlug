-- identity (1.62.x): only those who may choose what roles can do
-- (identity.roles:manage, owners) change a company's role settings and named
-- roles, in the database too: a query that slipped past the service still
-- cannot hand a role more access. Reading stays with the company (everyone's
-- access is worked out from these rows at each request).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE POLICY roles_manage_insert ON role_setting AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_permission('identity.roles:manage'));
CREATE POLICY roles_manage_update ON role_setting AS RESTRICTIVE FOR UPDATE
  USING (app_has_permission('identity.roles:manage')) WITH CHECK (app_has_permission('identity.roles:manage'));
CREATE POLICY roles_manage_delete ON role_setting AS RESTRICTIVE FOR DELETE
  USING (app_has_permission('identity.roles:manage'));

CREATE POLICY roles_manage_insert ON named_role AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_permission('identity.roles:manage'));
CREATE POLICY roles_manage_update ON named_role AS RESTRICTIVE FOR UPDATE
  USING (app_has_permission('identity.roles:manage')) WITH CHECK (app_has_permission('identity.roles:manage'));
CREATE POLICY roles_manage_delete ON named_role AS RESTRICTIVE FOR DELETE
  USING (app_has_permission('identity.roles:manage'));

-- +goose Down
DROP POLICY IF EXISTS roles_manage_delete ON named_role;
DROP POLICY IF EXISTS roles_manage_update ON named_role;
DROP POLICY IF EXISTS roles_manage_insert ON named_role;
DROP POLICY IF EXISTS roles_manage_delete ON role_setting;
DROP POLICY IF EXISTS roles_manage_update ON role_setting;
DROP POLICY IF EXISTS roles_manage_insert ON role_setting;
