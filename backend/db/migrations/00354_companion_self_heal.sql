-- +goose Up
-- LinkedIn companion healing (1.264.0, companion 1.26.0). A small pool of
-- private page samples (pages a read failed on, was rescued on by the
-- companion's own fallback, and worked on; each checked by the server before
-- it is kept, 14 days) is what a fix is made from and checked on. A fix may
-- be asked for by HyPlug itself when a read keeps failing, tried with the
-- agency's companions (one at a time), kept when the read works again and
-- taken back when it does not; it holds selectors or find recipes (data that
-- can only find elements), and is used only over the value it was made for
-- (base). companion_heal_setting is the agency's choice: try, only suggest,
-- or nothing (no row: try). Companies' own page names in kept samples are
-- masked, as the companion masks them since 1.26.0.
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE companion_read
  ADD COLUMN rescued integer NOT NULL DEFAULT 0 CHECK (rescued >= 0),
  ADD COLUMN doubted integer NOT NULL DEFAULT 0 CHECK (doubted >= 0),
  ADD COLUMN last_unsure_at timestamptz; -- when a read last worked only by the companion's own fallback, or gave a value that did not look right

CREATE TABLE companion_heal_sample (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id         text NOT NULL REFERENCES tenant (id),
  read              text NOT NULL CHECK (read ~ '^[a-z][a-z_]{1,39}$'),
  companion_version text NOT NULL CHECK (companion_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,6}$'),
  kind              text NOT NULL CHECK (kind IN ('failed', 'rescued', 'worked')),
  nodes             jsonb NOT NULL CHECK (jsonb_typeof(nodes) = 'array' AND jsonb_array_length(nodes) BETWEEN 1 AND 1500),
  keys              text[] NOT NULL DEFAULT '{}' CHECK (cardinality(keys) <= 60),
  -- {"<place>": [element numbers]}: what the read's places found there.
  found             jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(found) = 'object' AND length(found::text) <= 16384),
  cut               boolean NOT NULL DEFAULT false,
  reported_by       text NOT NULL,
  page_hash         text NOT NULL CHECK (page_hash ~ '^[0-9a-f]{64}$'),
  kept_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, read, page_hash)
);
CREATE INDEX companion_heal_sample_read_idx ON companion_heal_sample (tenant_id, read, kind, kept_at DESC);
CREATE INDEX companion_heal_sample_kept_idx ON companion_heal_sample (kept_at);
ALTER TABLE companion_heal_sample ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_heal_sample
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE companion_fix
  ADD COLUMN origin     text NOT NULL DEFAULT 'owner' CHECK (origin IN ('owner', 'auto')),
  ADD COLUMN confidence text CHECK (confidence IN ('high', 'medium')),
  ADD COLUMN note       text CHECK (note IS NULL OR length(note) <= 300),
  -- {"pages": [{"id", "kind", "by" (a number, never who), "day"}], "failingPages", "rescuedPages", "workingPages", "reporters",
  --  "baseline": {"<read>": {"worked", "failed"}}}
  ADD COLUMN evidence   jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence) = 'object' AND length(evidence::text) <= 16384),
  -- {"since", "reports", "dropped", "reads": {"<read>": {"worked", "failed", "fellBack"}}}: how its reads went, counts only.
  ADD COLUMN outcome    jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(outcome) = 'object' AND length(outcome::text) <= 16384),
  ADD COLUMN trial_started_at timestamptz,
  ADD COLUMN trial_ends_at    timestamptz;
ALTER TABLE companion_fix DROP CONSTRAINT companion_fix_status_check;
ALTER TABLE companion_fix ADD CONSTRAINT companion_fix_status_check
  CHECK (status IN ('suggesting', 'ready', 'no_fix', 'failed', 'applied', 'dismissed', 'undone', 'trial', 'rolled_back'));
ALTER TABLE companion_fix ADD CONSTRAINT companion_fix_trial_check
  CHECK (status <> 'trial' OR (trial_started_at IS NOT NULL AND trial_ends_at IS NOT NULL));
-- One fix is tried at a time in an agency: what its reads then do is that fix's doing.
CREATE UNIQUE INDEX companion_fix_one_trial_idx ON companion_fix (tenant_id) WHERE status = 'trial';

-- An applied fix's place: selectors, or find recipes; and the value it was
-- made for (null: applied before 1.264.0, the server's file as it was then).
ALTER TABLE companion_page_override
  ADD COLUMN recipes jsonb CHECK (recipes IS NULL OR (jsonb_typeof(recipes) = 'array' AND jsonb_array_length(recipes) BETWEEN 1 AND 4)),
  ADD COLUMN base    jsonb CHECK (base IS NULL OR jsonb_typeof(base) = 'object');
ALTER TABLE companion_page_override DROP CONSTRAINT companion_page_override_selectors_check;
ALTER TABLE companion_page_override ADD CONSTRAINT companion_page_override_value_check
  CHECK ((recipes IS NULL AND cardinality(selectors) BETWEEN 1 AND 12) OR (recipes IS NOT NULL AND cardinality(selectors) = 0));

CREATE TABLE companion_heal_setting (
  tenant_id  text PRIMARY KEY REFERENCES tenant (id),
  mode       text NOT NULL DEFAULT 'trial' CHECK (mode IN ('off', 'suggest', 'trial')),
  version    integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE companion_heal_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companion_heal_setting
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY heal_setting_manage_insert ON companion_heal_setting AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_permission('companion.actions:manage'));
CREATE POLICY heal_setting_manage_update ON companion_heal_setting AS RESTRICTIVE FOR UPDATE
  USING (app_has_permission('companion.actions:manage')) WITH CHECK (app_has_permission('companion.actions:manage'));

-- A company's own page name in a sample kept before now names a client: masked.
UPDATE companion_page_sample
   SET nodes = regexp_replace(nodes::text, '"((?:https://www\.linkedin\.com)?)/company/[a-z0-9-]{1,100}/"', '"\1/company/*"', 'g')::jsonb
 WHERE nodes::text ~ '/company/[a-z0-9-]{1,100}/"';

-- The worker's upkeep (00313) forgets the pool's samples over 14 days old too,
-- and never a fix being tried.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION companion_forget_old_reads()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM companion_read WHERE day < current_date - 30 RETURNING 1),
  samples AS (DELETE FROM companion_page_sample WHERE kept_at < now() - interval '30 days' RETURNING 1),
  pool AS (DELETE FROM companion_heal_sample WHERE kept_at < now() - interval '14 days' RETURNING 1),
  fixes AS (DELETE FROM companion_fix f WHERE f.asked_at < now() - interval '30 days' AND f.status NOT IN ('applied', 'trial')
              AND NOT EXISTS (SELECT 1 FROM companion_page_override o WHERE o.fix_id = f.id) RETURNING 1)
  SELECT ((SELECT count(*) FROM gone) + (SELECT count(*) FROM samples) + (SELECT count(*) FROM pool) + (SELECT count(*) FROM fixes))::integer
$$;
-- +goose StatementEnd

-- Whether a read goes wrong too often (domain_heal.go, FailingRead): it failed 3 times or more, at least one time in 5
-- (LinkedIn often changes a page for some people first), or most of its reads failed or worked
-- only by the companion's own fallback, or with a value that did not look right (unsure).
-- +goose StatementBegin
CREATE FUNCTION companion_read_goes_wrong(worked bigint, failed bigint, unsure bigint)
RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (failed >= 3 AND failed * 5 >= worked + failed) OR (failed + unsure >= 3 AND (failed + unsure) * 2 > worked + failed)
$$;
-- +goose StatementEnd

-- For the worker's hourly round: the agencies with something to heal or look
-- at (a read that goes wrong too often, a fix being tried, an applied one). Ids only.
-- +goose StatementBegin
CREATE FUNCTION companion_heal_due()
RETURNS TABLE (tenant_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.tenant_id FROM companion_fix f WHERE f.status = 'trial'
  UNION
  SELECT o.tenant_id FROM companion_page_override o
  UNION
  SELECT r.tenant_id FROM companion_read r WHERE r.day >= current_date - 1
   GROUP BY r.tenant_id, r.read, r.companion_version
  HAVING companion_read_goes_wrong(sum(r.worked), sum(r.failed), sum(r.rescued) + sum(r.doubted))
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION companion_heal_due() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION companion_heal_due() TO hiringplug_app;

-- For the server's alert email: the reads whose own fixes of HyPlug's need
-- someone, across every agency (counts only, no agency's data): stopped
-- (tried, or in use and undone because it stopped working, the reason
-- p_stopped), or one for a developer (also once its card was put away; not
-- one that only needs the companion updated, the reason p_companion), since
-- then and as long as the read goes wrong with no newer fix in use.
-- +goose StatementBegin
CREATE FUNCTION companion_heal_outcomes(p_since interval, p_stopped text, p_companion text)
RETURNS TABLE (read text, outcome text, agencies integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT x.read, x.outcome, count(DISTINCT x.tenant_id)::integer
    FROM (SELECT f.tenant_id, f.read,
                 CASE WHEN f.status IN ('no_fix', 'dismissed') THEN 'developer' ELSE 'stopped' END AS outcome
            FROM companion_fix f
           WHERE ((f.origin = 'auto' AND f.reason IS DISTINCT FROM p_companion AND (f.status = 'no_fix' OR (f.status = 'dismissed' AND f.changes = '[]')))
                  OR (f.decided_by = 'system' AND (f.status = 'rolled_back' OR (f.status = 'undone' AND f.reason = p_stopped))))
             AND NOT EXISTS (SELECT 1 FROM companion_fix n WHERE n.tenant_id = f.tenant_id AND n.read = f.read
                                AND n.asked_at > f.asked_at AND n.status IN ('ready', 'trial', 'applied'))
             AND ((f.status <> 'dismissed' AND coalesce(f.decided_at, f.asked_at) >= now() - p_since)
                  OR EXISTS (SELECT 1 FROM companion_read r
                              WHERE r.tenant_id = f.tenant_id AND r.read = f.read AND r.day >= current_date - 1
                              GROUP BY r.companion_version
                             HAVING companion_read_goes_wrong(sum(r.worked), sum(r.failed), sum(r.rescued) + sum(r.doubted))))) AS x
   GROUP BY x.read, x.outcome
   ORDER BY x.read, x.outcome
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION companion_heal_outcomes(interval, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION companion_heal_outcomes(interval, text, text) TO hiringplug_app;

-- The bell: a fix HyPlug kept, stopped or has waiting (linkedin_fix).
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published',
                              'jobadder_brought', 'security', 'linkedin_fix']);

-- +goose Down
UPDATE notification_state SET muted_kinds = array_remove(muted_kinds, 'linkedin_fix');
ALTER TABLE notification_state DROP CONSTRAINT notification_state_muted_kinds_check;
ALTER TABLE notification_state ADD CONSTRAINT notification_state_muted_kinds_check
  CHECK (muted_kinds <@ ARRAY['applicant', 'task', 'offer_approval', 'interview', 'cv_formatted', 'profile_created', 'job_created',
                              'company_created', 'client_answer', 'ai_limit', 'stale_records', 'mention', 'blind_ad', 'ad_published',
                              'jobadder_brought', 'security']);
DROP FUNCTION IF EXISTS companion_heal_outcomes(interval, text, text);
DROP FUNCTION IF EXISTS companion_heal_due();
DROP FUNCTION IF EXISTS companion_read_goes_wrong(bigint, bigint, bigint);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION companion_forget_old_reads()
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (DELETE FROM companion_read WHERE day < current_date - 30 RETURNING 1),
  samples AS (DELETE FROM companion_page_sample WHERE kept_at < now() - interval '30 days' RETURNING 1),
  fixes AS (DELETE FROM companion_fix f WHERE f.asked_at < now() - interval '30 days' AND f.status <> 'applied'
              AND NOT EXISTS (SELECT 1 FROM companion_page_override o WHERE o.fix_id = f.id) RETURNING 1)
  SELECT ((SELECT count(*) FROM gone) + (SELECT count(*) FROM samples) + (SELECT count(*) FROM fixes))::integer
$$;
-- +goose StatementEnd
DROP TABLE IF EXISTS companion_heal_setting;
-- Before 1.264.0 a place held selectors only: a fix with recipes cannot stay applied.
DELETE FROM companion_page_override WHERE recipes IS NOT NULL;
ALTER TABLE companion_page_override DROP CONSTRAINT companion_page_override_value_check;
ALTER TABLE companion_page_override ADD CONSTRAINT companion_page_override_selectors_check CHECK (cardinality(selectors) BETWEEN 1 AND 12);
ALTER TABLE companion_page_override DROP COLUMN recipes, DROP COLUMN base;
UPDATE companion_fix SET status = 'undone' WHERE status IN ('trial', 'rolled_back')
   OR (status = 'applied' AND NOT EXISTS (SELECT 1 FROM companion_page_override o WHERE o.fix_id = companion_fix.id));
DROP INDEX companion_fix_one_trial_idx;
ALTER TABLE companion_fix DROP CONSTRAINT companion_fix_trial_check;
ALTER TABLE companion_fix DROP CONSTRAINT companion_fix_status_check;
ALTER TABLE companion_fix ADD CONSTRAINT companion_fix_status_check
  CHECK (status IN ('suggesting', 'ready', 'no_fix', 'failed', 'applied', 'dismissed', 'undone'));
ALTER TABLE companion_fix DROP COLUMN origin, DROP COLUMN confidence, DROP COLUMN note, DROP COLUMN evidence,
  DROP COLUMN outcome, DROP COLUMN trial_started_at, DROP COLUMN trial_ends_at;
DROP TABLE IF EXISTS companion_heal_sample;
ALTER TABLE companion_read DROP COLUMN rescued, DROP COLUMN doubted, DROP COLUMN last_unsure_at;
