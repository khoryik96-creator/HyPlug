-- The audit log is append-only for the app: its database login may add
-- entries and read them, never change or remove one, so a fault or an
-- attacker in the app cannot rewrite who did what. (Every table gets
-- SELECT, INSERT, UPDATE and DELETE by default; see 00001_platform.sql.)
-- A change that must touch old entries (such as erasing a person's details)
-- is a SECURITY DEFINER function that does only that.

-- +goose Up
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM hiringplug_app;

-- +goose Down
GRANT UPDATE, DELETE ON audit_log TO hiringplug_app;
