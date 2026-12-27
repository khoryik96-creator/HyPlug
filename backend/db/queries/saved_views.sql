-- Queries owned by the saved_views module. Run inside a tenant-scoped
-- transaction; row-level security shows each person their own only.

-- name: InsertSavedView :one
INSERT INTO saved_view (tenant_id, user_id, kind, name, query)
VALUES (app_current_tenant(), app_current_user(), @kind, @name, @query)
RETURNING *;

-- name: ListSavedViews :many
SELECT * FROM saved_view WHERE kind = @kind ORDER BY created_at, id;

-- name: CountSavedViews :one
SELECT count(*)::int FROM saved_view WHERE kind = @kind;

-- name: UpdateSavedView :one
UPDATE saved_view SET name = coalesce(sqlc.narg(name)::text, name), query = coalesce(sqlc.narg(query)::jsonb, query), updated_at = now()
WHERE id = @id
RETURNING *;

-- name: DeleteSavedView :one
DELETE FROM saved_view WHERE id = @id RETURNING kind;
