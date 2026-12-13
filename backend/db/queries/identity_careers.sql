-- The careers page address (1.181.0; identity module, careers_address.go):
-- the address a company has now, and those it had before (tenant_former_slug),
-- which still find its page. Kept apart from identity.sql, which would pass
-- 500 lines (1.182.2).

-- The company behind a public careers page address it has now or had before
-- (no tenant scope yet: the function returns only the company id, name and
-- the address it has now, 1.181.0).
-- name: CareersTenant :one
SELECT tenant_id::text AS tenant_id, tenant_name::text AS tenant_name, careers_slug::text AS careers_slug
FROM app_careers_tenant_by_any(@slug::text);

-- Whether another company has this careers address now or had it before.
-- name: CareersSlugTaken :one
SELECT app_careers_slug_taken(@slug::text, app_current_tenant())::boolean AS taken;

-- The company row, locked while its careers address changes (two changes at once: the second waits, then sees the first).
-- name: LockTenant :one
SELECT id, name, careers_slug::text AS careers_slug FROM tenant WHERE id = app_current_tenant() FOR UPDATE;

-- name: SetCareersSlug :one
UPDATE tenant SET careers_slug = @slug WHERE id = app_current_tenant()
RETURNING id, name, careers_slug::text AS careers_slug;

-- The address the company had: kept, so links already shared still find it.
-- When it was changed is when the change got the company's lock, not when its
-- transaction began (1.182.2): two changes at once keep the order they were
-- made in, and the oldest is the one trimmed.
-- name: KeepFormerSlug :exec
INSERT INTO tenant_former_slug (slug, tenant_id, changed_at) VALUES (@slug, app_current_tenant(), clock_timestamp())
ON CONFLICT (slug) DO NOTHING;

-- An address the company had and takes again is no longer a former one.
-- name: DropFormerSlug :exec
DELETE FROM tenant_former_slug WHERE slug = @slug;

-- At most this many former addresses are kept: the oldest beyond go (1.182.1).
-- name: TrimFormerSlugs :exec
DELETE FROM tenant_former_slug WHERE slug IN (
  SELECT slug FROM tenant_former_slug ORDER BY changed_at DESC, slug OFFSET @keep::integer);
