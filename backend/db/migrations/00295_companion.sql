-- The LinkedIn companion (1.187.0): the actions an owner or admin turned off
-- for the agency, and how the companion's reads went (counts only, a day at a
-- time, by read and companion version; the outline of a page a read last
-- failed on: tag names, ids and classes, never text). The server's alerts read
-- the failures across every company through companion_read_failures (counts
-- only, no company's data), and the upkeep forgets days over 30 everywhere
-- (companion_forget_old_reads).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE companion_action_off (
  tenant_id text NOT NULL REFERENCES tenant (id),
  action    text NOT NULL CHECK (action ~ '^[a-z][a-z_]{1,39}$'),
  off_by    text NOT NULL,
  off_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, action)
);

CREATE TABLE companion_read (
  tenant_id         text NOT NULL REFERENCES tenant (id),
  day               date NOT NULL,
  read              text NOT NULL CHECK (read ~ '^[a-z][a-z_]{1,39}$'),
  companion_version text NOT NULL CHECK (companion_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$'),
  worked            integer NOT NULL DEFAULT 0 CHECK (worked >= 0),
  failed            integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
  last_failed_at    timestamptz,
  outline           jsonb CHECK (outline IS NULL OR (jsonb_typeof(outline) = 'array' AND jsonb_array_length(outline) <= 300)),
  PRIMARY KEY (tenant_id, day, read, companion_version)
);
CREATE INDEX companion_read_day_idx ON companion_read (day);

-- Every table holding tenant data has row-level security (a test checks this).
ALTER TABLE companion_action_off ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_action_off
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
ALTER TABLE companion_read ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_read
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- For the server's alert email: reads that failed at least p_at_least times
-- since p_since and more often than they worked, across every company.
-- +goose StatementBegin
CREATE FUNCTION companion_read_failures(p_since interval, p_at_least integer)
RETURNS TABLE (read text, companion_version text, worked integer, failed integer, agencies integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT r.read, r.companion_version, sum(r.worked)::integer, sum(r.failed)::integer, count(DISTINCT r.tenant_id)::integer
    FROM companion_read r
   WHERE r.day >= (now() - p_since)::date
   GROUP BY r.read, r.companion_version
  HAVING sum(r.failed) >= p_at_least AND sum(r.failed) > sum(r.worked)
   ORDER BY r.read, r.companion_version
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION companion_read_failures(interval, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION companion_read_failures(interval, integer) TO hiringplug_app;

-- For the worker's upkeep: days over 30 forgotten at every company, also one
-- whose companions no longer tell HyPlug anything. Returns how many rows went.
-- +goose StatementBegin
CREATE FUNCTION companion_forget_old_reads()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM companion_read WHERE day < current_date - 30 RETURNING 1)
  SELECT count(*)::integer FROM gone
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION companion_forget_old_reads() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION companion_forget_old_reads() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS companion_forget_old_reads();
DROP FUNCTION IF EXISTS companion_read_failures(interval, integer);
DROP TABLE IF EXISTS companion_read;
DROP TABLE IF EXISTS companion_action_off;
