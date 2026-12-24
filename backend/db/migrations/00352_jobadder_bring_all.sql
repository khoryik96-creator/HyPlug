-- Bring in all (1.262.0; jobadder, documents, candidates, notifications,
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
--  * jobadder_import.people_in_at: everyone's notes and files are in. An
--    import writes the people first; one brought in before their notes and
--    résumé are there would be without them for good.
--  * jobadder_file.is_resume: whether it becomes a CV when its person is
--    brought in (TakenAsCV, domain_read.go; a test compares the two): what
--    is still to be read, and how much room is needed, count those only.
--  * app_candidates_in_bin: who in the Bin has one of these emails, numbers
--    or this LinkedIn profile: nobody deleted comes back as someone new.
--  * candidate_duplicate_review: a new candidate whose email in JobAdder is
--    a candidate's with another name is one to look at too (same_email).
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
  resumes_left   integer NOT NULL DEFAULT 0 CHECK (resumes_left >= 0),  -- older than a profile has room for, or not taken: still in the archive
  to_review      integer NOT NULL DEFAULT 0 CHECK (to_review >= 0),     -- made, and put on Possible duplicates
  owners         jsonb NOT NULL DEFAULT '{}'::jsonb,                    -- {"<user>": how many of those made are theirs}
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
  -- While running: stepping aside for a batch of 200, waiting for the virus scanner or an import, since when.
  waiting_for    text CHECK (waiting_for IN ('batch', 'scanner', 'import')),
  waiting_since  timestamptz,
  -- Its pace: done when the count began, and the last count's people a minute.
  pace_since     timestamptz,
  pace_from      integer NOT NULL DEFAULT 0,
  per_minute     integer CHECK (per_minute >= 0),
  import_seen    text NOT NULL DEFAULT '',  -- an import that stopped half way, which whoever started it or pressed Go on was told of
  paused_why     text CHECK (paused_why IN ('person', 'access', 'failures', 'disk', 'database', 'scanner', 'import', 'died')),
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

ALTER TABLE jobadder_import ADD COLUMN people_in_at timestamptz;
UPDATE jobadder_import SET people_in_at = finished_at;

-- +goose StatementBegin
CREATE FUNCTION app_jobadder_is_resume(meta text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  listed jsonb;
  kind text;
BEGIN
  listed := replace(meta, '\u0000', '')::jsonb; -- a NUL is left out of a text, as when it is read
  IF jsonb_typeof(listed -> 'type') = 'string' THEN
    kind := listed ->> 'type';
  ELSIF jsonb_typeof(listed -> 'type' -> 'name') = 'string' THEN
    kind := listed -> 'type' ->> 'name';
  END IF;
  IF kind IS NULL OR kind !~ '[^[:space:]]' THEN
    RETURN true; -- of no type
  END IF;
  kind := regexp_replace(kind, '([[:lower:]])([[:upper:]])', '\1 \2', 'g'); -- FormattedResume: two words
  kind := regexp_replace(kind, '([[:alnum:]])([[:upper:]][[:lower:]])', '\1 \2', 'g');
  RETURN lower(kind) ~ '(^|[^[:alnum:]])(resume|cv|résumé)([^[:alnum:]]|$)';
EXCEPTION WHEN others THEN
  RETURN true; -- not to be read: of no type
END
$$;
-- +goose StatementEnd
ALTER TABLE jobadder_file ADD COLUMN is_resume boolean GENERATED ALWAYS AS (app_jobadder_is_resume(meta)) STORED;

ALTER TABLE candidate_duplicate_review DROP CONSTRAINT candidate_duplicate_review_reason_check;
ALTER TABLE candidate_duplicate_review ADD CONSTRAINT candidate_duplicate_review_reason_check CHECK (reason IN ('same_phone', 'same_email'));

-- One merged into another candidate is hidden as in the Bin, but is not in
-- it. The names are compared in Go, never shown.
CREATE INDEX candidate_binned_idx ON candidate (tenant_id) WHERE binned_at IS NOT NULL;
CREATE FUNCTION app_candidates_in_bin(p_emails text[], p_linkedin text, p_phones text[])
  RETURNS TABLE (first_name text, last_name text, by_phone boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT s.first_name, s.last_name, NOT s.by_address FROM (
      SELECT c.id, c.first_name, c.last_name, c.phone, c.alt_phone,
        coalesce(c.email = ANY (p_emails), false) OR coalesce(c.alt_email = ANY (p_emails), false)
          OR coalesce(app_linkedin_profile(c.linkedin_url) = app_linkedin_profile(p_linkedin), false) AS by_address
      FROM candidate c
      WHERE c.tenant_id = app_current_tenant() AND c.binned_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM candidate_merge m WHERE m.tenant_id = c.tenant_id AND m.duplicate_id = c.id)
    ) s
    WHERE s.by_address OR s.phone = ANY (p_phones) OR s.alt_phone = ANY (p_phones)
    ORDER BY s.id LIMIT 20
$$;
REVOKE ALL ON FUNCTION app_candidates_in_bin(text[], text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_candidates_in_bin(text[], text, text[]) TO hiringplug_app;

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
DROP FUNCTION IF EXISTS app_candidates_in_bin(text[], text, text[]);
DROP INDEX IF EXISTS candidate_binned_idx;
DELETE FROM candidate_duplicate_review WHERE reason = 'same_email';
ALTER TABLE candidate_duplicate_review DROP CONSTRAINT candidate_duplicate_review_reason_check;
ALTER TABLE candidate_duplicate_review ADD CONSTRAINT candidate_duplicate_review_reason_check CHECK (reason IN ('same_phone'));
ALTER TABLE jobadder_file DROP COLUMN IF EXISTS is_resume;
DROP FUNCTION IF EXISTS app_jobadder_is_resume(text);
ALTER TABLE jobadder_import DROP COLUMN IF EXISTS people_in_at;
DROP FUNCTION IF EXISTS document_imported_waiting();
DROP INDEX IF EXISTS document_imported_waiting_idx;
DROP TABLE IF EXISTS jobadder_bring_refused;
DROP TABLE IF EXISTS jobadder_bring_run;
