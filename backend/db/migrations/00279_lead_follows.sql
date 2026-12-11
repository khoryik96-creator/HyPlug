-- leads module (1.168.0): Leads › Clients, as CV Studio's Signed clients:
-- each person follows companies (their clients) to pull their LinkedIn job
-- ads. One row per person and company; LinkedIn's number for the company
-- (its jobs search's f_C) is kept once read, and when its ads were pulled.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE lead_follow (
  tenant_id           text NOT NULL REFERENCES tenant (id),
  user_id             text NOT NULL,
  company_id          text NOT NULL CHECK (company_id ~ '^comp_[0-9a-hjkmnp-tv-z]{26}$'),
  linkedin_company_id text CHECK (linkedin_company_id ~ '^[0-9]{1,24}$'),
  last_pulled_at      timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, company_id)
);
ALTER TABLE lead_follow ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_follows ON lead_follow
  USING (tenant_id = app_current_tenant() AND user_id = app_current_user() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND user_id = app_current_user() AND app_has_permission('leads:manage'));

-- +goose Down
DROP TABLE lead_follow;
