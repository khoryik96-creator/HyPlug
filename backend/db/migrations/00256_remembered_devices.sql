-- +goose Up
-- Remember this device: after the authenticator code, a person can choose to
-- have a browser remembered for 30, 60 or 90 days, so the code is not asked
-- there again (the password still is). The browser keeps a random token;
-- only its SHA-256 hash is kept here. A device stops counting when it
-- expires, when the company's limit (below) has passed since it was
-- remembered, or once the person's sessions are ended (a password changed or
-- reset, deactivated): it must have been remembered at or after
-- tokens_valid_after. A lower limit shortens the rows for good.
CREATE TABLE remembered_device (
  id           text PRIMARY KEY DEFAULT new_id('rdev') CHECK (id ~ '^rdev_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  user_id      text NOT NULL,
  token_hash   bytea NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  -- What the person sees in the list, e.g. "Chrome on Windows".
  label        text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_used_at timestamptz,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  CHECK (expires_at > created_at)
);
CREATE INDEX remembered_device_user ON remembered_device (tenant_id, user_id);
ALTER TABLE remembered_device ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON remembered_device
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- The longest an owner lets a device be remembered: 0 (never), 30, 60 or 90 days.
ALTER TABLE tenant ADD COLUMN two_step_remember_max_days smallint NOT NULL DEFAULT 90
  CHECK (two_step_remember_max_days IN (0, 30, 60, 90));

-- +goose Down
ALTER TABLE tenant DROP COLUMN two_step_remember_max_days;
DROP TABLE remembered_device;
