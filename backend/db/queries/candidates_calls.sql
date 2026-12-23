-- candidates: screening calls and update calls (screening_call, 00076, its
-- kind, 00349; removed_at and transcript_note_id, 00253) and their salary
-- snapshots. A call whose note
-- was deleted is kept, marked removed: it no longer counts or shows, but its
-- salary snapshot and the date the salary follows stay.

-- Screening calls, and with update_calls the update calls too, latest first
-- (by when they were, then when logged).
-- name: ListScreeningCalls :many
SELECT * FROM screening_call
WHERE candidate_id = @candidate_id AND removed_at IS NULL AND (kind = 'screening' OR @update_calls::boolean)
ORDER BY called_on DESC, created_at DESC;

-- The date of the latest call that set the salary, whichever kind (none: no
-- such call), a removed one too: the salary still follows it.
-- name: LatestSalaryCall :one
SELECT max(called_on)::date AS called_on FROM screening_call WHERE candidate_id = @candidate_id AND salary_recorded;

-- name: InsertScreeningCall :one
INSERT INTO screening_call (tenant_id, candidate_id, kind, called_on, called_by, note_id, transcript_note_id, salary_recorded, created_by, save_key, save_print)
VALUES (app_current_tenant(), @candidate_id, @kind, @called_on, @called_by, sqlc.narg(note_id), sqlc.narg(transcript_note_id), @salary_recorded, app_current_user(),
  sqlc.narg(save_key), sqlc.narg(save_print))
RETURNING *;

-- A call sent again under the name its form gave it (save_key, 00337) is kept
-- once: saves under one name take turns, and the one kept is found.
-- name: TakeScreeningSaveKey :exec
SELECT pg_advisory_xact_lock(hashtextextended('screening save ' || app_current_tenant() || ' ' || app_current_user() || ' ' || @save_key::text, 0));

-- name: ScreeningCallSavedUnder :one
SELECT * FROM screening_call WHERE save_key = @save_key::text AND created_by = app_current_user();

-- A call whose note was deleted (or, with no note, its whole
-- recording) is marked removed (1.127.1).
-- name: RemoveScreeningCallOfNote :many
UPDATE screening_call SET removed_at = now()
WHERE removed_at IS NULL AND (note_id = @note_id::text OR (note_id IS NULL AND transcript_note_id = @note_id::text))
RETURNING id, candidate_id, kind;

-- name: InsertScreeningSalarySnapshot :exec
INSERT INTO screening_call_salary(call_id,snapshot) VALUES (@call_id,@snapshot);
-- name: ScreeningSalarySnapshots :many
SELECT * FROM screening_call_salary WHERE call_id=ANY(@call_ids::text[]);

-- Screening and update calls made between two days (reports: each user's
-- activity), not those removed; by these people (everyone's when none). The Go side
-- treats a full read (LIMIT) as too much to count at once.
-- name: ScreeningCallsBetween :many
SELECT id, candidate_id, kind, called_by, called_on, created_at, note_id FROM screening_call
WHERE called_on >= @from_day AND called_on <= @to_day AND removed_at IS NULL
  AND (coalesce(cardinality(@called_by_ids::text[]), 0) = 0 OR called_by = ANY(@called_by_ids::text[]))
LIMIT 200000;

-- Which of some notes were written with a screening or update call kept here
-- (reports: such a note is the call, not another one).
-- name: ScreeningCallNoteIDs :many
SELECT note_id::text FROM screening_call WHERE note_id = ANY(@note_ids::text[]);
