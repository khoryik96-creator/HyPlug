-- Queries owned by the dictations module. Run inside a tenant-scoped transaction
-- (but OldDictationTenants, the worker's upkeep, and DictationSpeed, the
-- server's checks: across every company).

-- name: InsertDictation :one
INSERT INTO dictation (tenant_id, created_by, language, storage_key, keep)
VALUES (app_current_tenant(), app_current_user(), @language, @storage_key, @keep)
RETURNING *;

-- name: MyDictation :one
-- One of the person's own dictations (nobody else's).
SELECT * FROM dictation WHERE id = @id AND created_by = app_current_user();

-- name: LockDictation :one
SELECT * FROM dictation WHERE id = @id FOR UPDATE;

-- name: FinishDictation :exec
-- The recording read (or not): its text or why, what read it and how long
-- that took, and the recording forgotten.
UPDATE dictation
SET status = @status, text = sqlc.narg(text), error = sqlc.narg(error), seconds = sqlc.narg(seconds),
    reader = sqlc.narg(reader), read_seconds = sqlc.narg(read_seconds), storage_key = NULL, finished_at = now()
WHERE id = @id;

-- name: FailDictationKeepingRecording :exec
-- Not read for a passing reason (too late: the speech reader busy or
-- restarting): why, with the recording kept so it can be read again.
UPDATE dictation
SET status = 'failed', text = NULL, error = @error, seconds = NULL, finished_at = now()
WHERE id = @id;

-- name: RetryDictation :one
-- One of the person's own dictations (a part of a recorded call) that failed
-- with its recording kept, being read again.
UPDATE dictation
SET status = 'reading', error = NULL, finished_at = NULL, asked_at = now()
WHERE id = @id AND created_by = app_current_user() AND status = 'failed' AND keep AND storage_key IS NOT NULL
RETURNING *;

-- name: OldDictationTenants :many
SELECT t::text AS id FROM dictation_old_tenants() t;

-- name: DictationSpeed :one
-- How fast recordings were read in the last hour (every company's; counts and times only).
SELECT s.pieces::bigint AS pieces, s.waiting::bigint AS waiting,
       coalesce(s.words_after, 0)::double precision AS words_after, coalesce(s.slowest, 0)::double precision AS slowest,
       s.parakeet_pieces::bigint AS parakeet_pieces, s.parakeet_seconds::double precision AS parakeet_seconds, s.parakeet_work::double precision AS parakeet_work,
       s.whisper_pieces::bigint AS whisper_pieces, s.whisper_seconds::double precision AS whisper_seconds, s.whisper_work::double precision AS whisper_work,
       s.both_pieces::bigint AS both_pieces, s.english_by_whisper::bigint AS english_by_whisper
FROM dictation_speed() s;

-- name: OldDictations :many
-- Dictations made over an hour ago (their recordings, if any left, to delete).
SELECT id, storage_key FROM dictation WHERE created_at < now() - interval '1 hour';

-- name: DeleteDictations :exec
DELETE FROM dictation WHERE id = ANY(@ids::text[]);

-- name: InsertSort :one
INSERT INTO dictation_sort (tenant_id, created_by, sections, amounts, kind)
VALUES (app_current_tenant(), app_current_user(), @sections, @amounts, @kind)
RETURNING id;

-- name: MySort :one
SELECT * FROM dictation_sort WHERE id = @id AND created_by = app_current_user();

-- name: LockSort :one
SELECT * FROM dictation_sort WHERE id = @id FOR UPDATE;

-- name: SaveSortPart :exec
-- What the AI has written so far, to show; the whole sort takes its place (FinishSort).
UPDATE dictation_sort SET result = @result WHERE id = @id AND status = 'sorting';

-- name: FinishSort :exec
UPDATE dictation_sort
SET status = @status, result = sqlc.narg(result), error = sqlc.narg(error),
    input_tokens = @input_tokens, output_tokens = @output_tokens, amounts = '{}', finished_at = now()
WHERE id = @id;

-- name: DeleteOldSorts :exec
DELETE FROM dictation_sort WHERE created_at < now() - interval '1 hour';
