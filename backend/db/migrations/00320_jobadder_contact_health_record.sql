-- jobadder module (1.226.1): a contact's health score remembers the record
-- it scored (its SHA-256), so a release with triage never sorts a newer
-- extraction by an older score (hp jobadder-contacts again first), and the
-- scores are read with candidate scope All only, as the archive they come
-- from (their reasons can quote a name).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_contact_health ADD COLUMN record_sha256 text;
CREATE POLICY archive_scope ON jobadder_contact_health AS RESTRICTIVE FOR SELECT USING (app_scope_all());

-- +goose Down
DROP POLICY IF EXISTS archive_scope ON jobadder_contact_health;
ALTER TABLE jobadder_contact_health DROP COLUMN IF EXISTS record_sha256;
