-- Exchange rates to the ringgit (rates module): Bank Negara Malaysia's daily
-- rates, fetched by the Go worker, so a salary in another currency can be
-- shown as about how much it is in RM. Not company data: one table for the
-- whole server (no tenant_id), read by every company, written only through
-- exchange_rate_save() by the fetch job.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE exchange_rate (
  currency   text PRIMARY KEY CHECK (currency ~ '^[A-Z]{3}$' AND currency <> 'MYR'),
  unit       integer NOT NULL CHECK (unit BETWEEN 1 AND 1000000),
  rate       numeric(20, 8) NOT NULL CHECK (rate > 0),  -- ringgit for `unit` units of the currency
  rate_date  date NOT NULL,                              -- the day Bank Negara quoted it
  fetched_at timestamptz NOT NULL DEFAULT now()
);
REVOKE INSERT, UPDATE, DELETE ON exchange_rate FROM hiringplug_app;

-- +goose StatementBegin
CREATE FUNCTION exchange_rate_save(p_currency text, p_unit integer, p_rate numeric, p_date date) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO exchange_rate (currency, unit, rate, rate_date, fetched_at)
  VALUES (p_currency, p_unit, p_rate, p_date, now())
  ON CONFLICT (currency) DO UPDATE
    SET unit = EXCLUDED.unit, rate = EXCLUDED.rate, rate_date = EXCLUDED.rate_date, fetched_at = EXCLUDED.fetched_at
$$;

-- When the next fetch is due: a day after the last one stored, or now when
-- there is none or it is older. NULL when a fetch is already waiting,
-- running or held after a restore (other than p_running, the job asking),
-- so the server has one. Locked until the caller's transaction ends, so two
-- workers asking at once cannot both queue one.
CREATE FUNCTION exchange_rate_fetch_due(p_running text DEFAULT NULL) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  last_fetch timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('exchange_rates.fetch'));
  IF EXISTS (SELECT 1 FROM job WHERE kind = 'exchange_rates.fetch' AND status IN ('pending', 'running', 'held')
               AND id IS DISTINCT FROM p_running) THEN
    RETURN NULL;
  END IF;
  SELECT max(fetched_at) INTO last_fetch FROM exchange_rate;
  RETURN greatest(now(), coalesce(last_fetch + interval '1 day', now()));
END
$$;

-- The company whose queue runs the server's fetch: the first one made. Only
-- its id is read; the job reads and writes no company's data.
CREATE FUNCTION exchange_rate_fetch_tenant() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM tenant ORDER BY created_at, id LIMIT 1
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION exchange_rate_save(text, integer, numeric, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION exchange_rate_fetch_due(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION exchange_rate_fetch_tenant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION exchange_rate_save(text, integer, numeric, date) TO hiringplug_app;
GRANT EXECUTE ON FUNCTION exchange_rate_fetch_due(text) TO hiringplug_app;
GRANT EXECUTE ON FUNCTION exchange_rate_fetch_tenant() TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS exchange_rate_fetch_tenant();
DROP FUNCTION IF EXISTS exchange_rate_fetch_due(text);
DROP FUNCTION IF EXISTS exchange_rate_save(text, integer, numeric, date);
DROP TABLE IF EXISTS exchange_rate;
