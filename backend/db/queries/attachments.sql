-- attachments module: files kept with a contact, a job or a placement.
-- Run inside a tenant-scoped transaction.

-- name: ListAttachments :many
SELECT * FROM attachment WHERE subject_type = @subject_type AND subject_id = @subject_id ORDER BY created_at DESC, id DESC;

-- The files kept with several records of a kind (a copy of a candidate's data
-- names those of their placements, 1.306.1).
-- name: ListAttachmentsOf :many
SELECT * FROM attachment WHERE subject_type = @subject_type AND subject_id = ANY(@subject_ids::text[]) ORDER BY created_at DESC, id DESC;

-- Until the transaction ends, no record is merged or deleted for good with its
-- files: one adding a file sees first whether the record is still there.
-- Shared: two add files at once.
-- name: HoldAttachmentSubjects :exec
SELECT pg_advisory_xact_lock_shared(hashtextextended('attachment subjects:' || app_current_tenant(), 0));

-- Moving or deleting records' files with them: waits for files just being
-- added, so that those go along.
-- name: TakeAttachmentSubjects :exec
SELECT pg_advisory_xact_lock(hashtextextended('attachment subjects:' || app_current_tenant(), 0));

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
