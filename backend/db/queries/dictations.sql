-- Queries owned by the dictations module. Run inside a tenant-scoped transaction.

-- name: InsertDictation :one
INSERT INTO dictation (tenant_id, created_by, language, storage_key)
VALUES (app_current_tenant(), app_current_user(), @language, @storage_key)
RETURNING *;

-- name: MyDictation :one
-- One of the person's own dictations (nobody else's).
SELECT * FROM dictation WHERE id = @id AND created_by = app_current_user();

-- name: LockDictation :one
SELECT * FROM dictation WHERE id = @id FOR UPDATE;

-- name: FinishDictation :exec
-- The recording read (or not): its text or why, and the recording forgotten.
UPDATE dictation
SET status = @status, text = sqlc.narg(text), error = sqlc.narg(error), seconds = sqlc.narg(seconds),
    storage_key = NULL, finished_at = now()
WHERE id = @id;

-- name: OldDictations :many
-- Dictations made over an hour ago (their recordings, if any left, to delete).
SELECT id, storage_key FROM dictation WHERE created_at < now() - interval '1 hour';

-- name: DeleteDictations :exec
DELETE FROM dictation WHERE id = ANY(@ids::text[]);
