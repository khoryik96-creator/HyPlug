-- +goose Up
-- Recorded calls through an update (1.251.0). keep: a part of a recorded
-- call, whose recording is kept when it was not read for a passing reason,
-- to be read again (others are deleted once read or given up, as before).
-- And every company's dictations over an hour old (a kept recording
-- included) go in the worker's hourly upkeep, also at a company where
-- nobody dictates any more (until now only the next dictation deleted them).
ALTER TABLE dictation ADD COLUMN keep boolean NOT NULL DEFAULT false;

-- The companies with dictations over an hour old, for the upkeep (across
-- every company: each is then cleaned up in its own transaction).
-- +goose StatementBegin
CREATE FUNCTION dictation_old_tenants() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT tenant_id FROM dictation WHERE created_at < now() - interval '1 hour' ORDER BY tenant_id
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION dictation_old_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dictation_old_tenants() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS dictation_old_tenants();
ALTER TABLE dictation DROP COLUMN IF EXISTS keep;
