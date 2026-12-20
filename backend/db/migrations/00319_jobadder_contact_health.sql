-- jobadder module (1.226.0): cleaning up migrated contacts. Each JobAdder
-- contact in the archive (not live) is given a health score and a bucket by
-- plain rules (hp jobadder-contacts: no AI, no email sent): keep, check,
-- moved (worth following: they gave jobs or placements, but their email no
-- longer works, is at the domain of another company, or they went quiet) or dead
-- (no history, and old or with no usable email). A release with triage makes
-- live only the buckets chosen (keep and check by default); the others are
-- left out as 'triaged' and stay in the archive, through later imports too,
-- until someone brings them in.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE jobadder_contact_health (
  record_id     text PRIMARY KEY,
  tenant_id     text NOT NULL REFERENCES tenant (id),
  bucket        text NOT NULL CHECK (bucket IN ('keep', 'check', 'moved', 'dead')),
  score         smallint NOT NULL CHECK (score BETWEEN 0 AND 100),
  reasons       text[] NOT NULL DEFAULT '{}',
  email_status  text NOT NULL CHECK (email_status IN ('valid', 'risky', 'invalid', 'unknown', 'none')),
  last_active   date,
  jobs          integer NOT NULL DEFAULT 0 CHECK (jobs >= 0),
  placements    integer NOT NULL DEFAULT 0 CHECK (placements >= 0),
  scored_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, record_id) REFERENCES jobadder_record (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX jobadder_contact_health_bucket_idx ON jobadder_contact_health (tenant_id, bucket, score DESC);
ALTER TABLE jobadder_contact_health ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_contact_health
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_left_out_check,
  ADD CONSTRAINT jobadder_record_left_out_check CHECK (left_out IN ('no_company', 'no_job', 'no_start_date', 'in_bin', 'held', 'triaged'));

-- +goose Down
UPDATE jobadder_record SET left_out = 'held' WHERE left_out = 'triaged';
ALTER TABLE jobadder_record DROP CONSTRAINT jobadder_record_left_out_check,
  ADD CONSTRAINT jobadder_record_left_out_check CHECK (left_out IN ('no_company', 'no_job', 'no_start_date', 'in_bin', 'held'));
DROP TABLE IF EXISTS jobadder_contact_health;
