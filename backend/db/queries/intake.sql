-- Queries owned by the intake module. Run inside a tenant-scoped transaction.

-- name: InsertImport :one
INSERT INTO cv_import (tenant_id, source, read_free, created_by) VALUES (app_current_tenant(), @source, @read_free, app_current_user())
RETURNING *;

-- name: GetImport :one
SELECT * FROM cv_import WHERE id = @id AND created_by = app_current_user();

-- The user's latest imports.
-- name: ListImports :many
SELECT * FROM cv_import WHERE created_by = app_current_user() ORDER BY created_at DESC, id DESC LIMIT 30;

-- sender_*: who sent the file (a WhatsApp chat, an email), kept until it is read.
-- name: InsertItem :one
INSERT INTO cv_import_item (tenant_id, import_id, file_name, document_id, candidate_id, status, error, sender_name, sender_phone, sender_email)
VALUES (app_current_tenant(), @import_id, @file_name, sqlc.narg(document_id), sqlc.narg(candidate_id), @status, sqlc.narg(error),
        sqlc.narg(sender_name), sqlc.narg(sender_phone), sqlc.narg(sender_email))
RETURNING *;

-- name: ListItems :many
SELECT * FROM cv_import_item WHERE import_id = ANY(@import_ids::text[]) ORDER BY created_at, id;

-- The import file a document came from, while it is being read.
-- name: ReadingItemByDocument :one
SELECT * FROM cv_import_item WHERE document_id = @document_id AND status = 'reading';

-- Read: who sent it is no longer kept (1.192.0).
-- name: FinishItem :exec
UPDATE cv_import_item SET status = @status, candidate_id = sqlc.narg(candidate_id), error = sqlc.narg(error), updated_at = now(),
       sender_name = NULL, sender_phone = NULL, sender_email = NULL
WHERE id = @id;

-- The user's CVs (imported any way) read since then that became a profile
-- (created) or were added to one (added), newest first (the bell's notices).
-- name: ReadSinceBy :many
SELECT i.id, i.candidate_id, i.file_name, i.status, i.updated_at
  FROM cv_import_item i JOIN cv_import c ON c.tenant_id = i.tenant_id AND c.id = i.import_id
 WHERE c.created_by = @user_id AND i.status IN ('created', 'added') AND i.candidate_id IS NOT NULL
   AND i.updated_at >= @since
 ORDER BY i.updated_at DESC, i.id DESC
 LIMIT 50;

-- A candidate merge that can be undone for 30 days (1.192.0): the import
-- files it pointed to the candidate kept (and which were marked merged
-- already), and only those back, as they were.
-- name: MoveImportItemsNoted :many
WITH old AS (SELECT o.id, o.merged FROM cv_import_item o WHERE o.candidate_id = sqlc.arg(from_id)::text FOR UPDATE)
UPDATE cv_import_item i SET candidate_id = sqlc.arg(to_id)::text, merged = true FROM old WHERE i.id = old.id
RETURNING i.id, old.merged AS was_merged;

-- name: MoveImportItemsBack :many
UPDATE cv_import_item SET candidate_id = sqlc.arg(to_id)::text, merged = (id = ANY(sqlc.arg(was_merged)::text[]))
WHERE candidate_id = sqlc.arg(from_id)::text AND id = ANY(sqlc.arg(ids)::text[]) RETURNING id;
