-- saved_views module: each person's own views of the lists of candidates,
-- contacts and companies (1.288.0): a name, and what the list is narrowed to
-- as the app keeps it. Only that person reads or changes them.
--
-- And the indexes behind the lists' new filters: who was in touch lately (by
-- the notes and emails of the last months), and the job ads out linked to a
-- company.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE saved_view (
  id         text PRIMARY KEY DEFAULT new_id('view') CHECK (id ~ '^view_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id  text NOT NULL REFERENCES tenant (id),
  user_id    text NOT NULL REFERENCES app_user (id),
  kind       text NOT NULL CHECK (kind IN ('candidate', 'contact', 'company')),
  name       text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  query      jsonb NOT NULL CHECK (jsonb_typeof(query) = 'object' AND length(query::text) <= 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX saved_view_name_key ON saved_view (tenant_id, user_id, kind, lower(name));

ALTER TABLE saved_view ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_views ON saved_view
  USING (tenant_id = app_current_tenant() AND user_id = app_current_user())
  WITH CHECK (tenant_id = app_current_tenant() AND user_id = app_current_user());

CREATE INDEX note_in_touch_idx ON note (tenant_id, subject_type, created_at);
CREATE INDEX email_sent_idx ON email (tenant_id, (coalesce(sent_at, created_at))) WHERE status = 'sent';
CREATE INDEX job_lead_company_idx ON job_lead (tenant_id, company_id) WHERE company_id IS NOT NULL;

-- +goose Down
DROP INDEX IF EXISTS job_lead_company_idx;
DROP INDEX IF EXISTS email_sent_idx;
DROP INDEX IF EXISTS note_in_touch_idx;
DROP TABLE IF EXISTS saved_view;
