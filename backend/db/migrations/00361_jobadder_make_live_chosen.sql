-- jobadder module: making live only some of what waits.
--
-- jobadder_transfer_run_record: the records a release was asked to make
--   live (those chosen on the Waiting list, with the companies, jobs and
--   contacts they hang off), kept while the run is queued or running and
--   dropped once it ends. A release without any is of everything waiting.
-- jobadder_transfer_run.chosen: how many they were (NULL: everything).
--
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_transfer_run
  ADD COLUMN chosen integer CHECK (chosen > 0),
  ADD CONSTRAINT jobadder_transfer_run_chosen_release CHECK (chosen IS NULL OR action = 'release'),
  ADD CONSTRAINT jobadder_transfer_run_tenant_key UNIQUE (tenant_id, id);

CREATE TABLE jobadder_transfer_run_record (
  tenant_id text NOT NULL,
  run_id    text NOT NULL,
  record_id text NOT NULL,
  PRIMARY KEY (run_id, record_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES jobadder_transfer_run (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, record_id) REFERENCES jobadder_record (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX jobadder_transfer_run_record_record_idx ON jobadder_transfer_run_record (tenant_id, record_id);
ALTER TABLE jobadder_transfer_run_record ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_transfer_run_record
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE IF EXISTS jobadder_transfer_run_record;
ALTER TABLE jobadder_transfer_run
  DROP CONSTRAINT IF EXISTS jobadder_transfer_run_tenant_key,
  DROP CONSTRAINT IF EXISTS jobadder_transfer_run_chosen_release,
  DROP COLUMN IF EXISTS chosen;
