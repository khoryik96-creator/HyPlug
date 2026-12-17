-- +goose Up
-- matching (1.218.0): Bola tells a recruiter when someone could fit one of
-- their open or on-hold jobs. Every hour, each such job's possible
-- candidates are worked out as its owner; those found by meaning as a
-- strong or good match (or checked by the AI as a strong fit) are kept
-- here once each. Only someone added to HyPlug, or with a new CV, since the
-- job's first check is new for it: everyone else found is noted with no
-- alert (baseline), however the ranking shifts. The owner's Today list
-- shows the new ones for 7 days.
-- Committed migrations are never edited (CI enforces this): add a new file.
CREATE TABLE match_alert (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  job_id       text NOT NULL CHECK (length(job_id) <= 40),
  candidate_id text NOT NULL CHECK (length(candidate_id) <= 40),
  baseline     boolean NOT NULL DEFAULT false,
  found_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, job_id, candidate_id)
);
CREATE INDEX match_alert_new_idx ON match_alert (tenant_id, job_id, found_at) WHERE NOT baseline;

ALTER TABLE match_alert ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_alert
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- When each job's possible candidates were last checked for new ones, and
-- when its first full check was done (baselined_at; null: still to come,
-- as for a job passed over because its owner may not find candidates or
-- its reading by meaning was not ready).
CREATE TABLE match_watch (
  tenant_id    text NOT NULL REFERENCES tenant (id),
  job_id       text NOT NULL CHECK (length(job_id) <= 40),
  checked_at   timestamptz NOT NULL DEFAULT now(),
  baselined_at timestamptz,
  PRIMARY KEY (tenant_id, job_id)
);

ALTER TABLE match_watch ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON match_watch
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- The companies with an open or on-hold job (ids only): the worker's
-- hourly upkeep queues each one's check, as no one is signed in.
-- +goose StatementBegin
CREATE FUNCTION job_order_watched_tenants() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT tenant_id FROM job_order WHERE status IN ('open', 'on_hold') ORDER BY tenant_id
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_order_watched_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_order_watched_tenants() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS job_order_watched_tenants();
DROP TABLE IF EXISTS match_watch;
DROP TABLE IF EXISTS match_alert;
