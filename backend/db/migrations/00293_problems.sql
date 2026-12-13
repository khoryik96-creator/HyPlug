-- problems module (1.185.0): errors people hit in the app, kept for the
-- helpers (Settings › System › Problems). One row per problem: its kind,
-- cleaned message, page and version; signature is the problem without its
-- version (a hash of kind, message without numbers or IDs, and page), so a
-- problem seen on an earlier version is not new; fingerprint adds the
-- version. problem_person: who hit it (how many people). Nothing in either
-- names a person but their user ID; the app cleans every text before it is
-- kept (no emails, phones, amounts, long numbers or query strings).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE problem (
  id          text PRIMARY KEY DEFAULT new_id('prob') CHECK (id ~ '^prob_[0-9a-hjkmnp-tv-z]{26}$'),
  tenant_id   text NOT NULL REFERENCES tenant (id),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  signature   text NOT NULL CHECK (signature ~ '^[0-9a-f]{64}$'),
  kind        text NOT NULL CHECK (kind IN ('page_crash', 'page_error', 'promise_rejection', 'server_error', 'companion')),
  message     text NOT NULL CHECK (length(message) <= 400),
  route       text NOT NULL CHECK (length(route) <= 300),
  version     text NOT NULL CHECK (length(version) BETWEEN 1 AND 40),
  detail      text NOT NULL DEFAULT '' CHECK (length(detail) <= 1200),
  times       integer NOT NULL DEFAULT 1 CHECK (times >= 1),
  created_by  text NOT NULL,
  first_seen  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, fingerprint)
);
CREATE INDEX problem_last_seen_idx ON problem (tenant_id, last_seen DESC);
CREATE INDEX problem_signature_idx ON problem (tenant_id, signature, first_seen);
CREATE INDEX problem_created_by_idx ON problem (tenant_id, created_by, first_seen);
-- The retention (problem_prune): across companies, by last seen.
CREATE INDEX problem_expiry_idx ON problem (last_seen);

CREATE TABLE problem_person (
  tenant_id  text NOT NULL REFERENCES tenant (id),
  problem_id text NOT NULL REFERENCES problem (id) ON DELETE CASCADE,
  user_id    text NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (problem_id, user_id)
);

-- Whoever is signed in records the problems they hit (the API checks who
-- may read them: problems:read); a company sees only its own.
ALTER TABLE problem ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON problem
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
ALTER TABLE problem_person ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON problem_person
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- The problems new since a version, over every company (the worker's alert
-- email to whoever looks after the server): first seen on that version, and
-- never on another before; and how many people hit them.
-- +goose StatementBegin
CREATE FUNCTION problem_new_since(p_version text)
RETURNS TABLE (problems integer, people integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(DISTINCT p.id)::integer, count(DISTINCT pp.user_id)::integer
    FROM problem p
    LEFT JOIN problem_person pp ON pp.problem_id = p.id
   WHERE p.version = p_version
     AND NOT EXISTS (SELECT 1 FROM problem o
                      WHERE o.tenant_id = p.tenant_id AND o.signature = p.signature
                        AND o.version <> p.version AND o.first_seen < p.first_seen)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION problem_new_since(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION problem_new_since(text) TO hiringplug_app;

-- Deletes, over every company, the problems not seen for p_keep (the
-- worker's hourly upkeep: 30 days), a batch at a time, each with its audit
-- entry; returns how many.
-- +goose StatementBegin
CREATE FUNCTION problem_prune(p_keep interval)
RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH gone AS (
    DELETE FROM problem WHERE id IN (
      SELECT id FROM problem WHERE last_seen < now() - p_keep ORDER BY last_seen LIMIT 5000)
    RETURNING tenant_id, id
  ), logged AS (
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
    SELECT tenant_id, 'system', 'problem.expired', 'problem', id FROM gone
  )
  SELECT count(*)::integer FROM gone
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION problem_prune(interval) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION problem_prune(interval) TO hiringplug_app;

-- +goose Down
DROP FUNCTION IF EXISTS problem_prune(interval);
DROP FUNCTION IF EXISTS problem_new_since(text);
DROP TABLE IF EXISTS problem_person;
DROP TABLE IF EXISTS problem;
