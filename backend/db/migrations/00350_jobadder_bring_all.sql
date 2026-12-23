-- Bring in all (1.261.0; jobadder, documents, candidates, notifications,
-- integrations modules and the job queue): everyone left in the JobAdder
-- archive brought into HyPlug in one run, in the background.
--
--  * jobadder_bring_run: one run, never a list of its 80,000 people. It
--    walks the archive (jobadder_person_waiting_idx: most recently active
--    first) and keeps where it got to; its counters are written in the
--    transaction that brings each person in, so a kill neither loses nor
--    repeats anyone. One unfinished run a company (jobadder_bring_run_one_idx).
--  * jobadder_bring_refused: who it did not bring in and why, a row each
--    (ids, a code and a message; the names are read from the archive).
--  * webhook_fan_out: nothing for a change made with app.no_webhooks on:
--    80,000 people brought in never send 80,000 messages to the company's
--    webhooks (their audit entries are written all the same).
--  * job_health: an import's work waits its turn after everyone's own (rank
--    9), for hours with 80,000 CVs. It is stuck only when none of that rank
--    in its queue was done in all that time; the server's alert email then
--    does not say a worker stopped while it works through them.
--  * app_candidate_with_linkedin(_except): who has this LinkedIn profile, by
--    its two indexes. It read the candidates in order until one fitted: all
--    of them for someone new (240 ms with 69,000 candidates), each time one
--    with LinkedIn is added or brought in.
--  * notification_state: the bell's jobadder_brought can be turned off.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE jobadder_bring_run (
  id             text PRIMARY KEY DEFAULT new_id('jba') CHECK (id ~ '^jba_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id      text NOT NULL REFERENCES tenant (id),
  status         text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'paused', 'stopped', 'done')),
  started_by     text NOT NULL,
  runs_as        text NOT NULL,  -- who brings them in: whoever started it, or last pressed Go on
  people         integer NOT NULL CHECK (people >= 0),  -- left in the archive when it started
  total          integer NOT NULL CHECK (total >= 0),   -- done and left, counted again as it goes
  made           integer NOT NULL DEFAULT 0 CHECK (made >= 0),
  joined         integer NOT NULL DEFAULT 0 CHECK (joined >= 0),
  refused        integer NOT NULL DEFAULT 0 CHECK (refused >= 0),
  files_added    integer NOT NULL DEFAULT 0 CHECK (files_added >= 0),
  -- Where the walk got to: the last person met, by last_active_at (null:
  -- among those never active) and id ('': at the top). A walk that ends
  -- starts again from the top for anyone added or changed behind it, until
  -- one finds nobody (walk_from: how many were done when this one began).
  walk_at        timestamptz,
  walk_id        text NOT NULL DEFAULT '',
  walk_from      integer NOT NULL DEFAULT -1,
  failed_in_row  integer NOT NULL DEFAULT 0,
  -- Each slice of the run takes the next number: a slice that lost its job
  -- (a stalled server) can no longer write.
  slice          integer NOT NULL DEFAULT 0,
  -- While running: stepping aside for a batch of 200, or waiting for the virus scanner, since when.
  waiting_for    text CHECK (waiting_for IN ('batch', 'scanner')),
  waiting_since  timestamptz,
  -- Its pace: done when the count began, and the last count's people a minute.
  pace_since     timestamptz,
  pace_from      integer NOT NULL DEFAULT 0,
  per_minute     integer CHECK (per_minute >= 0),
  paused_why     text CHECK (paused_why IN ('person', 'access', 'failures', 'disk', 'database', 'scanner', 'died')),
  paused_by      text,
  paused_at      timestamptz,
  ended_by       text,
  ended_at       timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((status = 'paused') = (paused_why IS NOT NULL)),
  CHECK ((status IN ('stopped', 'done')) = (ended_at IS NOT NULL))
);
CREATE INDEX jobadder_bring_run_tenant_idx ON jobadder_bring_run (tenant_id, id DESC);
CREATE UNIQUE INDEX jobadder_bring_run_one_idx ON jobadder_bring_run (tenant_id) WHERE status IN ('queued', 'running', 'paused');
ALTER TABLE jobadder_bring_run ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_bring_run
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY archive_scope ON jobadder_bring_run AS RESTRICTIVE FOR SELECT USING (app_scope_all());

CREATE TABLE jobadder_bring_refused (
  id            text PRIMARY KEY DEFAULT new_id('jbx') CHECK (id ~ '^jbx_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL,
  run_id        text NOT NULL,
  person_id     text NOT NULL,  -- kept when the person is removed from the archive
  code          text NOT NULL CHECK (length(code) BETWEEN 1 AND 100),
  message       text NOT NULL CHECK (length(message) <= 500),
  candidate_id  text,           -- the candidate in the way
  -- Something went wrong, no rule refused them: tried once more when the walk is over.
  failed        boolean NOT NULL DEFAULT false,
  tries         smallint NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, person_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES jobadder_bring_run (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX jobadder_bring_refused_run_idx ON jobadder_bring_refused (tenant_id, run_id, id);
ALTER TABLE jobadder_bring_refused ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_bring_refused
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY archive_scope ON jobadder_bring_refused AS RESTRICTIVE FOR SELECT USING (app_scope_all());

-- How many imported CVs still wait to be read, for the run's progress: a
-- number for owners and admins alone, so it does not ask of each of 80,000
-- whether its candidate may be seen (340 ms each time the page looks).
CREATE INDEX document_imported_waiting_idx ON document (tenant_id) WHERE imported AND (status = 'queued' OR parse_status = 'queued');
-- +goose StatementBegin
CREATE FUNCTION document_imported_waiting() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer FROM document
  WHERE tenant_id = app_current_tenant() AND imported AND (status = 'queued' OR parse_status = 'queued')
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION document_imported_waiting() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION document_imported_waiting() TO hiringplug_app;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION webhook_fan_out() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  w record;
  delivery text;
BEGIN
  IF current_setting('app.no_webhooks', true) = 'on' THEN
    RETURN NULL;
  END IF;
  FOR w IN SELECT id FROM webhook WHERE tenant_id = NEW.tenant_id AND active AND NEW.action = ANY (events) LOOP
    delivery := new_id('whd');
    INSERT INTO webhook_delivery (id, tenant_id, webhook_id, event, payload)
    VALUES (delivery, NEW.tenant_id, w.id, NEW.action, jsonb_build_object(
      'id', delivery, 'event', NEW.action, 'occurredAt', NEW.created_at, 'actorId', NEW.actor_id,
      'entity', jsonb_build_object('type', NEW.entity_type, 'id', NEW.entity_id), 'changes', NEW.changes));
    PERFORM job_enqueue(NEW.tenant_id, 'core', 'webhook.deliver', jsonb_build_object('deliveryId', delivery), NEW.request_id);
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_health(p_since interval, p_waiting interval)
RETURNS TABLE (dead integer, stuck integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH moving AS ( -- queues whose lowest-ranked work goes on
    SELECT DISTINCT queue FROM job WHERE status = 'done' AND finished_at > now() - p_waiting AND priority >= 9
  )
  SELECT count(*) FILTER (WHERE status = 'dead' AND finished_at > now() - p_since)::integer,
         count(*) FILTER (WHERE status = 'pending' AND run_after < now() - p_waiting
                            AND (priority < 9 OR queue NOT IN (SELECT queue FROM moving)))::integer
    FROM job
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_candidate_with_linkedin_except(p_url text, p_self text) RETURNS TABLE (id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH same AS MATERIALIZED ( -- each half by its own index, then the oldest: never the candidates in order until one fits
    SELECT c.id FROM candidate c
     WHERE c.tenant_id = app_current_tenant() AND c.linkedin_url IS NOT NULL AND c.binned_at IS NULL
       AND lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(p_url, '/'))
    UNION ALL
    SELECT c.id FROM candidate c
     WHERE c.tenant_id = app_current_tenant() AND c.linkedin_url IS NOT NULL AND c.binned_at IS NULL
       AND app_linkedin_profile(c.linkedin_url) = app_linkedin_profile(p_url)
  )
  SELECT s.id FROM same s WHERE s.id <> p_self ORDER BY s.id LIMIT 1
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_candidate_with_linkedin(p_url text) RETURNS TABLE (id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM app_candidate_with_linkedin_except(p_url, '')
$$;
-- +goose StatementEnd

ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published',
                              'jobadder_brought', 'security']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(muted_kinds, 'jobadder_brought');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published',
                              'security']);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION job_health(p_since interval, p_waiting interval)
RETURNS TABLE (dead integer, stuck integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FILTER (WHERE status = 'dead' AND finished_at > now() - p_since)::integer,
         count(*) FILTER (WHERE status = 'pending' AND run_after < now() - p_waiting)::integer
    FROM job
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION webhook_fan_out() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  w record;
  delivery text;
BEGIN
  FOR w IN SELECT id FROM webhook WHERE tenant_id = NEW.tenant_id AND active AND NEW.action = ANY (events) LOOP
    delivery := new_id('whd');
    INSERT INTO webhook_delivery (id, tenant_id, webhook_id, event, payload)
    VALUES (delivery, NEW.tenant_id, w.id, NEW.action, jsonb_build_object(
      'id', delivery, 'event', NEW.action, 'occurredAt', NEW.created_at, 'actorId', NEW.actor_id,
      'entity', jsonb_build_object('type', NEW.entity_type, 'id', NEW.entity_id), 'changes', NEW.changes));
    PERFORM job_enqueue(NEW.tenant_id, 'core', 'webhook.deliver', jsonb_build_object('deliveryId', delivery), NEW.request_id);
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_candidate_with_linkedin_except(p_url text, p_self text) RETURNS TABLE (id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT c.id FROM candidate c
    WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NULL AND c.linkedin_url IS NOT NULL AND c.id <> p_self
      AND (lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(p_url, '/'))
           OR app_linkedin_profile(c.linkedin_url) = app_linkedin_profile(p_url))
    ORDER BY c.id LIMIT 1
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_candidate_with_linkedin(p_url text) RETURNS TABLE (id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT c.id FROM candidate c
    WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NULL AND c.linkedin_url IS NOT NULL
      AND (lower(rtrim(c.linkedin_url, '/')) = lower(rtrim(p_url, '/'))
           OR app_linkedin_profile(c.linkedin_url) = app_linkedin_profile(p_url))
    ORDER BY c.id LIMIT 1
$$;
-- +goose StatementEnd
DROP FUNCTION IF EXISTS document_imported_waiting();
DROP INDEX IF EXISTS document_imported_waiting_idx;
DROP TABLE IF EXISTS jobadder_bring_refused;
DROP TABLE IF EXISTS jobadder_bring_run;
