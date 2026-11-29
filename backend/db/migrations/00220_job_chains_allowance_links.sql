-- After the review of 1.62.0 (post-migration P1, AI limits, server checks):
--
--  * job_cancel_held(..., p_stop): a held repeating job (a mailbox's sync, a
--    calendar's refresh) is either skipped (its chain goes on at its next
--    run) or stopped (its chain ends until the person reconnects or saves
--    the setting): a staging copy restored from production must be able to
--    stop reaching production's mailboxes.
--  * job_chain_stopped: a repeating job that died this many times in a row
--    is not queued again (jobqueue.ContinueChain), and Settings > System
--    says so (job_chains_stopped()).
--  * job_ai_inflight(kinds): the holds of one feature's work in progress, so
--    a feature's own limit is not held back by other features' work.
--  * ai_allowance_reached(): the AI worker asks it before each paid call
--    (like ai_paid_paused()), so a job queued within the allowance makes no
--    call once a limit is reached meanwhile.
--  * job_file_link_live(): a file link works only while a waiting or running
--    AI job carries it.
--  * server_process by kind and instance: each replica of a worker shows on
--    its own; server_process_forget() takes a removed one off the list.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up

-- +goose StatementBegin
CREATE FUNCTION job_cancel_held(p_tenant_id text, p_job_id text, p_stop boolean) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  n integer;
BEGIN
  UPDATE job SET status = 'dead', finished_at = now(), held_at = NULL, updated_at = now(),
                 last_error = CASE WHEN p_stop THEN 'Stopped after the server was restored: not run, and not repeated.'
                                   ELSE 'Cancelled after the server was restored: not run.' END
   WHERE (p_tenant_id IS NULL OR tenant_id = p_tenant_id) AND status = 'held' AND (p_job_id IS NULL OR id = p_job_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM job_restore_settle();
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_cancel_held(text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_cancel_held(text, text, boolean) TO hiringplug_app;

-- One row per repeating job (its kind and the payload field naming its
-- chain, such as a mailboxId) that was not queued again after dying
-- `deaths` times in a row. A chain started again since (the person
-- reconnected) has a job under way, and is not counted.
CREATE TABLE job_chain_stopped (
  tenant_id   text NOT NULL REFERENCES tenant (id),
  kind        text NOT NULL CHECK (length(kind) <= 80),
  chain_key   text NOT NULL CHECK (length(chain_key) <= 40),
  chain_value text NOT NULL CHECK (length(chain_value) <= 80),
  deaths      integer NOT NULL CHECK (deaths > 0),
  last_error  text CHECK (length(last_error) <= 1000),
  stopped_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, chain_key, chain_value)
);
ALTER TABLE job_chain_stopped ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON job_chain_stopped
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- Every company's stopped chains by kind, for the server checks.
-- +goose StatementBegin
CREATE FUNCTION job_chains_stopped() RETURNS TABLE (kind text, chains bigint, last_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.kind, count(*), max(s.stopped_at) FROM job_chain_stopped s
  WHERE NOT EXISTS (SELECT 1 FROM job j WHERE j.tenant_id = s.tenant_id AND j.kind = s.kind
                      AND j.status IN ('pending', 'running', 'held') AND j.payload->>s.chain_key = s.chain_value)
  GROUP BY s.kind ORDER BY s.kind
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_chains_stopped() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_chains_stopped() TO hiringplug_app;

-- job_ai_inflight (00151) for some kinds only: one feature's AI jobs and
-- their results.
-- +goose StatementBegin
CREATE FUNCTION job_ai_inflight(p_kinds text[])
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FROM job WHERE tenant_id = app_current_tenant() AND status IN ('pending', 'running')
  AND kind = ANY (p_kinds)
  AND (
    (queue = 'ai' AND kind IN ('assistant.ask', 'assistant.email', 'match.score', 'talent.rank',
      'jd.blind', 'cv.format_studio', 'interview_prep.write', 'company.industry'))
    OR (queue = 'ai' AND kind IN ('job.read_jd', 'document.parse_cv') AND payload->>'useAi' = 'true')
    OR (queue = 'core' AND kind IN ('assistant.answered', 'assistant.emailed', 'match.scored', 'talent.ranked',
      'jd.blinded', 'cv.studio_formatted', 'interview_prep.written', 'company.industried'))
    OR (queue = 'core' AND kind IN ('job.jd_read', 'document.cv_parsed') AND
        coalesce(payload->>'aiTokens', '0') NOT IN ('0', 'null'))
  )
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_ai_inflight(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_ai_inflight(text[]) TO hiringplug_app;

-- Which of a company's AI limits is reached now, for feature: 'month' (the
-- month's limit in tokens, or in money at its prices), 'day' (the daily
-- limit, all features together) or 'feature' (the feature's own monthly
-- limit); NULL when none is (or the feature is a provider check, which no
-- limit holds back). Settled use only: the asking job's own hold is not
-- counted against it. p_default_tokens is the server's monthly limit for a
-- company that set none (HP_AI_MONTHLY_TOKENS), p_time_zone the agency's
-- (HP_TIME_ZONE): the month and the day are counted there.
-- +goose StatementBegin
CREATE FUNCTION ai_allowance_reached(p_tenant_id text, p_feature text, p_default_tokens bigint, p_time_zone text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s ai_usage_setting%ROWTYPE;
  local_now timestamp := now() AT TIME ZONE p_time_zone;
  month_start timestamptz := date_trunc('month', local_now) AT TIME ZONE p_time_zone;
  day_start timestamptz := date_trunc('day', local_now) AT TIME ZONE p_time_zone;
  used_in bigint;
  used_out bigint;
  n bigint;
BEGIN
  IF p_feature = 'provider_check' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO s FROM ai_usage_setting WHERE tenant_id = p_tenant_id;
  SELECT coalesce(sum(input_tokens), 0), coalesce(sum(output_tokens), 0) INTO used_in, used_out
    FROM ai_use WHERE tenant_id = p_tenant_id AND used_at >= month_start;
  IF coalesce(s.limit_kind, 'tokens') = 'tokens' THEN
    IF used_in + used_out >= coalesce(s.limit_tokens, p_default_tokens) THEN
      RETURN 'month';
    END IF;
  ELSIF greatest(s.price_input_per_million, s.price_output_per_million) > 0
    AND (used_in * s.price_input_per_million + used_out * s.price_output_per_million) / 1000000 >= s.limit_money THEN
    RETURN 'month';
  END IF;
  IF s.daily_tokens IS NOT NULL THEN
    SELECT coalesce(sum(input_tokens + output_tokens), 0) INTO n FROM ai_use
      WHERE tenant_id = p_tenant_id AND used_at >= day_start;
    IF n >= s.daily_tokens THEN
      RETURN 'day';
    END IF;
  END IF;
  IF s.feature_tokens ? p_feature THEN
    SELECT coalesce(sum(input_tokens + output_tokens), 0) INTO n FROM ai_use
      WHERE tenant_id = p_tenant_id AND used_at >= month_start AND feature = p_feature;
    IF n >= (s.feature_tokens->>p_feature)::bigint THEN
      RETURN 'feature';
    END IF;
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION ai_allowance_reached(text, text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ai_allowance_reached(text, text, bigint, text) TO hiringplug_app, hiringplug_ai;

-- Whether a waiting or running AI job carries the file link signed sig for
-- the file key (its company's folder first): a link stops working once its
-- job is done, failed or held, whatever its expiry says.
-- +goose StatementBegin
CREATE FUNCTION job_file_link_live(p_key text, p_sig text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT length(p_sig) >= 32 AND EXISTS (
    SELECT 1 FROM job WHERE queue = 'ai' AND status IN ('pending', 'running')
      AND (position('/' IN p_key) = 0 OR tenant_id = split_part(p_key, '/', 1))
      AND strpos(payload::text, '/' || p_key || '?') > 0
      AND strpos(payload::text, 'sig=' || p_sig) > 0)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION job_file_link_live(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_file_link_live(text, text) TO hiringplug_app;

-- Each instance of a kind of process (a replica: its host and process id)
-- reports on its own row. Rows of before (instance '') are replaced by the
-- first report of an instance; an instance replaced over a week ago (a
-- restart started a new one) is forgotten by the next report.
ALTER TABLE server_process ADD COLUMN instance text NOT NULL DEFAULT '' CHECK (length(instance) <= 100);
ALTER TABLE server_process DROP CONSTRAINT server_process_pkey;
ALTER TABLE server_process ADD PRIMARY KEY (name, instance);

-- +goose StatementBegin
CREATE FUNCTION server_process_seen(p_name text, p_instance text, p_version text, p_started timestamptz) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM server_process WHERE name = p_name AND instance <> left(p_instance, 100)
    AND (instance = '' OR seen_at < now() - interval '7 days');
  INSERT INTO server_process (name, instance, version, started_at, seen_at)
  VALUES (p_name, left(p_instance, 100), left(p_version, 40), p_started, now())
  ON CONFLICT (name, instance) DO UPDATE
    SET version = EXCLUDED.version, started_at = EXCLUDED.started_at, seen_at = EXCLUDED.seen_at
$$;
-- A process of before instances, during an update.
CREATE OR REPLACE FUNCTION server_process_seen(p_name text, p_version text, p_started timestamptz) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO server_process (name, instance, version, started_at, seen_at)
  VALUES (p_name, '', left(p_version, 40), p_started, now())
  ON CONFLICT (name, instance) DO UPDATE
    SET version = EXCLUDED.version, started_at = EXCLUDED.started_at, seen_at = EXCLUDED.seen_at
$$;
CREATE FUNCTION server_process_forget(p_name text, p_instance text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM server_process WHERE name = p_name AND instance = p_instance RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM gone)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION server_process_seen(text, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION server_process_forget(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION server_process_seen(text, text, text, timestamptz) TO hiringplug_app, hiringplug_ai;
GRANT EXECUTE ON FUNCTION server_process_forget(text, text) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS server_process_forget(text, text);
DROP FUNCTION IF EXISTS server_process_seen(text, text, text, timestamptz);
DELETE FROM server_process WHERE instance <> '' AND name IN (SELECT name FROM server_process WHERE instance = '');
DELETE FROM server_process a USING server_process b
  WHERE a.name = b.name AND (a.seen_at, a.instance) < (b.seen_at, b.instance);
ALTER TABLE server_process DROP CONSTRAINT server_process_pkey;
ALTER TABLE server_process DROP COLUMN instance;
ALTER TABLE server_process ADD PRIMARY KEY (name);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION server_process_seen(p_name text, p_version text, p_started timestamptz) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO server_process (name, version, started_at, seen_at)
  VALUES (p_name, left(p_version, 40), p_started, now())
  ON CONFLICT (name) DO UPDATE
    SET version = EXCLUDED.version, started_at = EXCLUDED.started_at, seen_at = EXCLUDED.seen_at
$$;
-- +goose StatementEnd
DROP FUNCTION IF EXISTS job_file_link_live(text, text);
DROP FUNCTION IF EXISTS ai_allowance_reached(text, text, bigint, text);
DROP FUNCTION IF EXISTS job_ai_inflight(text[]);
DROP FUNCTION IF EXISTS job_chains_stopped();
DROP TABLE IF EXISTS job_chain_stopped;
DROP FUNCTION IF EXISTS job_cancel_held(text, text, boolean);
