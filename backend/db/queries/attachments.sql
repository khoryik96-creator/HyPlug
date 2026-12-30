-- attachments module: files kept with a contact, a job or a placement.
-- Run inside a tenant-scoped transaction.

-- name: ListAttachments :many
SELECT * FROM attachment WHERE subject_type = @subject_type AND subject_id = @subject_id ORDER BY created_at DESC, id DESC;

-- created_at: when it was added elsewhere (an import), else now.
-- name: InsertAttachment :one
INSERT INTO attachment (tenant_id, subject_type, subject_id, file_name, content_type, size_bytes, sha256, storage_key, imported_from, source_type, created_by, created_at)
VALUES (app_current_tenant(), @subject_type, @subject_id, @file_name, @content_type, @size_bytes, @sha256, @storage_key,
  sqlc.narg(imported_from), sqlc.narg(source_type), app_current_user(), coalesce(sqlc.narg(created_at)::timestamptz, now()))
RETURNING *;

-- name: GetAttachment :one
SELECT * FROM attachment WHERE id = @id;

-- The same file of the record (its name and bytes), kept already.
-- name: SameAttachment :one
SELECT id FROM attachment
WHERE subject_type = @subject_type AND subject_id = @subject_id AND file_name = @file_name AND sha256 = @sha256
ORDER BY id LIMIT 1;

-- name: DeleteAttachment :one
DELETE FROM attachment WHERE id = @id RETURNING storage_key;

-- The files of records deleted for good: what to remove from the store.
-- name: DeleteSubjectAttachments :many
DELETE FROM attachment WHERE subject_type = @subject_type AND subject_id = ANY(@subject_ids::text[]) RETURNING storage_key;

-- name: MoveSubjectAttachments :exec
UPDATE attachment SET subject_id = @to_id WHERE subject_type = @subject_type AND subject_id = @from_id;

-- name: CountPlacementAttachments :many
SELECT subject_id, count(*)::int AS files FROM attachment WHERE subject_type = 'placement' GROUP BY subject_id;
