-- jobadder module: Send to HyPlug. MigratorX uploads its export of a
-- JobAdder account here itself and HyPlug imports it on the job queue,
-- instead of someone copying ZIPs to the server and running hp
-- jobadder-import by hand.
--
-- jobadder_transfer_code: a code made in Settings › JobAdder import and
-- pasted into MigratorX. Only its SHA-256 is kept (and its first characters,
-- to recognise it). It acts for the owner or admin who made it, with
-- jobadder.transfer:send only (upload the export, ask for its import), for
-- 30 days or until revoked, and stops when its maker can no longer manage
-- transfers.
--
-- jobadder_transfer_file: each file of an export MigratorX sent (an object
-- part or a manifest), found again by its digest (a part's: of its objects
-- list; a manifest's: of the file), so that a part sent once is never sent
-- again: a later export of the same workspace lists the same parts, and
-- only its new ones are sent. received counts the bytes kept so far (a send
-- cut short goes on from there); complete once whole and checked. The bytes
-- are in HP_JOBADDER_TRANSFER_DIR (not the file store: backups leave them
-- out), named by tenant, kind and digest.
--
-- jobadder_transfer_run: an import, a sorting of the contacts or a release
-- asked for in Settings or by MigratorX, run on the core job queue (one at
-- a time per company): its step in plain words while it runs, then what it
-- did in numbers only (as the audit trail has them), or why it failed.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE jobadder_transfer_code (
  id           text PRIMARY KEY DEFAULT new_id('jxc') CHECK (id ~ '^jxc_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  code_hash    text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  prefix       text NOT NULL CHECK (length(prefix) <= 20),
  created_by   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at   timestamptz
);
CREATE INDEX jobadder_transfer_code_tenant_idx ON jobadder_transfer_code (tenant_id, id DESC);
ALTER TABLE jobadder_transfer_code ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_transfer_code
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- The company and maker behind a code, before any company is known (so
-- outside row-level security, like app_api_key): nothing for an unknown,
-- revoked or expired code; notes when it was last used (to the minute).
-- +goose StatementBegin
CREATE FUNCTION app_jobadder_transfer_code(p_hash text)
RETURNS TABLE (code_id text, tenant_id text, created_by text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE jobadder_transfer_code c SET last_used_at = now()
  WHERE c.code_hash = p_hash AND c.revoked_at IS NULL AND c.expires_at > now()
    AND (c.last_used_at IS NULL OR c.last_used_at < now() - interval '1 minute');
  RETURN QUERY SELECT c.id, c.tenant_id, c.created_by FROM jobadder_transfer_code c
    WHERE c.code_hash = p_hash AND c.revoked_at IS NULL AND c.expires_at > now();
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_jobadder_transfer_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_jobadder_transfer_code(text) TO hiringplug_app;

CREATE TABLE jobadder_transfer_file (
  id            text PRIMARY KEY DEFAULT new_id('jxf') CHECK (id ~ '^jxf_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id     text NOT NULL REFERENCES tenant (id),
  kind          text NOT NULL CHECK (kind IN ('part', 'manifest')),
  digest        text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  size          bigint NOT NULL CHECK (size > 0),
  received      bigint NOT NULL DEFAULT 0 CHECK (received >= 0 AND received <= size),
  -- A part's range of objects and how many it holds (as its manifest lists it).
  first_ordinal bigint CHECK (first_ordinal >= 1),
  last_ordinal  bigint CHECK (last_ordinal >= first_ordinal),
  objects       bigint CHECK (objects >= 1),
  -- A manifest: when MigratorX made the export (its createdAt).
  exported_at   timestamptz,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, kind, digest),
  CHECK (kind = 'manifest' OR (first_ordinal IS NOT NULL AND last_ordinal IS NOT NULL AND objects IS NOT NULL))
);
ALTER TABLE jobadder_transfer_file ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_transfer_file
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

CREATE TABLE jobadder_transfer_run (
  id           text PRIMARY KEY DEFAULT new_id('jxr') CHECK (id ~ '^jxr_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id    text NOT NULL REFERENCES tenant (id),
  action       text NOT NULL CHECK (action IN ('import', 'score_contacts', 'release')),
  -- An import's manifest (its digest); a release's contact buckets (empty: every contact).
  manifest     text CHECK (manifest ~ '^[0-9a-f]{64}$'),
  buckets      text[] NOT NULL DEFAULT '{}',
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  progress     text NOT NULL DEFAULT '' CHECK (length(progress) <= 500),
  summary      jsonb NOT NULL DEFAULT '{}'::jsonb,  -- numbers only, never a value
  error        text CHECK (length(error) <= 2000),
  started_by   text NOT NULL,                       -- the user, or the code (jxc_) that asked
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz,
  CHECK (action <> 'import' OR manifest IS NOT NULL)
);
CREATE INDEX jobadder_transfer_run_tenant_idx ON jobadder_transfer_run (tenant_id, id DESC);
-- One run at a time per company.
CREATE UNIQUE INDEX jobadder_transfer_run_one_idx ON jobadder_transfer_run (tenant_id) WHERE status IN ('queued', 'running');
ALTER TABLE jobadder_transfer_run ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobadder_transfer_run
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- +goose Down
DROP TABLE IF EXISTS jobadder_transfer_run;
DROP TABLE IF EXISTS jobadder_transfer_file;
DROP FUNCTION IF EXISTS app_jobadder_transfer_code(text);
DROP TABLE IF EXISTS jobadder_transfer_code;
