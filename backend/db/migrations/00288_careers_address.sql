-- identity module (1.181.0): an owner or admin changes the careers page
-- address (made from the company name at sign-up, e.g. "hiringplug-trial").
-- The addresses it had before keep working, so links already shared (job
-- boards, ads, Microsoft sign-in links) land on the page at its new address:
-- tenant_former_slug keeps them, and no other company may take one.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
CREATE TABLE tenant_former_slug (
  slug        text PRIMARY KEY CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 60),
  tenant_id   text NOT NULL REFERENCES tenant (id) ON DELETE CASCADE,
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tenant_former_slug_tenant_idx ON tenant_former_slug (tenant_id);
ALTER TABLE tenant_former_slug ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_former_slug
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

-- Whether another company has this address now or had it before (every
-- company's addresses are seen: SECURITY DEFINER).
-- +goose StatementBegin
CREATE FUNCTION app_careers_slug_taken(p_slug text, p_tenant text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM tenant WHERE careers_slug = lower(p_slug) AND id <> p_tenant)
        OR EXISTS (SELECT 1 FROM tenant_former_slug WHERE slug = lower(p_slug) AND tenant_id <> p_tenant)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_careers_slug_taken(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_careers_slug_taken(text, text) TO hiringplug_app;

-- The public careers page by an address it has now or had before: the
-- company, and the address it has now (the page moves to it).
-- +goose StatementBegin
CREATE FUNCTION app_careers_tenant_by_any(p_slug text) RETURNS TABLE (tenant_id text, tenant_name text, careers_slug text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT t.id, t.name, t.careers_slug FROM tenant t
    WHERE t.careers_slug = lower(p_slug)
       OR t.id = (SELECT f.tenant_id FROM tenant_former_slug f WHERE f.slug = lower(p_slug))
    ORDER BY t.careers_slug = lower(p_slug) DESC
    LIMIT 1
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app_careers_tenant_by_any(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_careers_tenant_by_any(text) TO hiringplug_app;

-- Microsoft sign-in links name the company by its address: a former one still finds it.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_microsoft_sign_in_tenants(p_slug text)
RETURNS TABLE (tenant_id text, microsoft_tenant_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.microsoft_tenant_id FROM tenant t
  WHERE t.microsoft_sign_in AND (p_slug IS NULL OR t.careers_slug = lower(p_slug)
    OR t.id = (SELECT f.tenant_id FROM tenant_former_slug f WHERE f.slug = lower(p_slug)))
  ORDER BY t.id LIMIT 2
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app_microsoft_sign_in_tenants(p_slug text)
RETURNS TABLE (tenant_id text, microsoft_tenant_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.id, t.microsoft_tenant_id FROM tenant t
  WHERE t.microsoft_sign_in AND (p_slug IS NULL OR t.careers_slug = lower(p_slug))
  ORDER BY t.id LIMIT 2
$$;
-- +goose StatementEnd
DROP FUNCTION IF EXISTS app_careers_tenant_by_any(text);
DROP FUNCTION IF EXISTS app_careers_slug_taken(text, text);
DROP TABLE IF EXISTS tenant_former_slug;
