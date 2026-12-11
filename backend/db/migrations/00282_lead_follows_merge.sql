-- leads module (1.170.2): a merge of two duplicate companies moves everyone's
-- follows of the one merged away to the one kept (the merging person's own
-- policy let them touch only their own). Follows stay each person's own in
-- the queries (user_id = app_current_user()); the policy keeps agencies apart.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
DROP POLICY own_follows ON lead_follow;
CREATE POLICY tenant_follows ON lead_follow
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP POLICY tenant_follows ON lead_follow;
CREATE POLICY own_follows ON lead_follow
  USING (tenant_id = app_current_tenant() AND user_id = app_current_user() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND user_id = app_current_user() AND app_has_permission('leads:manage'));
