-- +goose Up
-- job_shared_file (1.103.0): a private link to a job's original JD (the file
-- as uploaded) or an ad's blind version as a PDF, sent where files cannot go
-- (a WhatsApp message). Anyone with the link opens the file until expires_at
-- (14 days after it is made); only a hash of its secret is kept. The link
-- names its tenant and the secret is checked within it. It ends with its JD or
-- ad (deleted, or its job deleted), and does not open while its job is in the
-- bin. Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE job_shared_file (
  id             text PRIMARY KEY DEFAULT new_id('jsf') CHECK (id ~ '^jsf_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id      text NOT NULL REFERENCES tenant (id),
  jd_file_id     text REFERENCES job_description_file (id) ON DELETE CASCADE,
  ad_id          text REFERENCES job_ad (id) ON DELETE CASCADE,
  token_hash     bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_by     text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  opened         integer NOT NULL DEFAULT 0,
  last_opened_at timestamptz,
  CHECK ((jd_file_id IS NULL) <> (ad_id IS NULL)),
  CHECK (expires_at > created_at)
);
CREATE INDEX job_shared_file_jd_idx ON job_shared_file (jd_file_id) WHERE jd_file_id IS NOT NULL;
CREATE INDEX job_shared_file_ad_idx ON job_shared_file (ad_id) WHERE ad_id IS NOT NULL;

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE job_shared_file ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON job_shared_file
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE IF EXISTS job_shared_file;
