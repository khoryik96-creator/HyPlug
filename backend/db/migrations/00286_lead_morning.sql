-- leads module (1.179.0): the morning lead inbox. lead_morning_setting: whether
-- HyPlug searches JobStreet each morning for the titles of the open
-- jobs (through the internet search provider of the company, counted against its
-- monthly cap), and where. lead_morning: one such search a day, what it looked
-- for and how it went; the ads it finds become leads (origin web).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE lead_morning_setting (
  tenant_id   text PRIMARY KEY REFERENCES tenant (id),
  enabled     boolean NOT NULL DEFAULT false,
  region      text NOT NULL DEFAULT 'Malaysia' CHECK (length(btrim(region)) BETWEEN 1 AND 60),
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lead_morning_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_morning_setting
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:manage'));

CREATE TABLE lead_morning (
  tenant_id     text NOT NULL REFERENCES tenant (id),
  day           date NOT NULL,
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  region        text NOT NULL CHECK (length(region) <= 60),
  titles        text[] NOT NULL DEFAULT '{}',
  search_calls  integer NOT NULL DEFAULT 0 CHECK (search_calls >= 0),
  found         integer NOT NULL DEFAULT 0 CHECK (found >= 0),
  added         integer NOT NULL DEFAULT 0 CHECK (added >= 0),
  warnings      text[] NOT NULL DEFAULT '{}',
  error         text CHECK (length(error) <= 500),
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  PRIMARY KEY (tenant_id, day)
);
ALTER TABLE lead_morning ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_morning
  USING (tenant_id = app_current_tenant() AND app_has_permission('leads:read'))
  WITH CHECK (tenant_id = app_current_tenant() AND app_has_permission('leads:read'));

-- The inbox reads the fresh open leads not looked at yet.
CREATE INDEX job_lead_inbox_idx ON job_lead (tenant_id, first_seen_at DESC) WHERE status = 'new' AND closed_at IS NULL;

-- +goose Down
DROP INDEX job_lead_inbox_idx;
DROP TABLE lead_morning;
DROP TABLE lead_morning_setting;
