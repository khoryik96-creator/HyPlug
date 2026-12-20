-- reports module: a forecast typed over a candidate's worked-out one (the
-- fee at their stage's weight). One per application, kept with the stage it
-- was typed at and the application's version then (every move raises it):
-- it counts until the candidate is moved again, so one moved away and back,
-- or a client's answer taken back, does not bring an old typed forecast
-- back. It holds money, so the database shows it only for roles that see
-- fees (placements.fees:read); changing it also needs reports.forecast:update
-- and jobs.salary:read (the fee, and so its currency, is worked out from the
-- job's salary budget, which only they see).
-- Which candidates someone may type over (their own, or anyone's with
-- reports.forecast:read) is checked by the service.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE forecast_typed (
  tenant_id      text NOT NULL REFERENCES tenant (id),
  application_id text NOT NULL,
  stage          text NOT NULL CHECK (stage IN ('submitted', 'interview', 'offer', 'placed')),
  version        integer NOT NULL, -- the application's, when it was typed
  amount         numeric(14, 2) NOT NULL CHECK (amount >= 0),
  currency       text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  typed_by       text NOT NULL,
  typed_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, application_id),
  FOREIGN KEY (tenant_id, application_id) REFERENCES application (tenant_id, id) ON DELETE CASCADE
);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE forecast_typed ENABLE ROW LEVEL SECURITY;
CREATE POLICY fees_read ON forecast_typed FOR SELECT
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read'));
CREATE POLICY type_insert ON forecast_typed FOR INSERT
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read')
              AND app_has_permission('reports.forecast:update')
         AND app_has_permission('jobs.salary:read'));
CREATE POLICY type_update ON forecast_typed FOR UPDATE
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read')
         AND app_has_permission('reports.forecast:update')
         AND app_has_permission('jobs.salary:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read')
              AND app_has_permission('reports.forecast:update')
         AND app_has_permission('jobs.salary:read'));
CREATE POLICY type_delete ON forecast_typed FOR DELETE
  USING (tenant_id = app_current_tenant() AND app_has_permission('placements.fees:read')
         AND app_has_permission('reports.forecast:update')
         AND app_has_permission('jobs.salary:read'));

-- +goose Down
DROP TABLE IF EXISTS forecast_typed;
