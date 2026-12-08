-- Queries owned by the notes module. Run inside a tenant-scoped transaction:
-- row-level security limits every query to the current tenant, and sensitive
-- notes to users with notes.sensitive:read.

-- name: InsertNote :one
INSERT INTO note (tenant_id, subject_type, subject_id, kind, body, sensitive, author_id, author_name)
VALUES (app_current_tenant(), @subject_type, @subject_id, @kind, @body, @sensitive, app_current_user(), @author_name)
RETURNING *;

-- name: ListNotes :many
SELECT * FROM note WHERE subject_type = @subject_type AND subject_id = @subject_id ORDER BY id DESC LIMIT 500;

-- name: HiddenSensitiveNotes :one
SELECT app_hidden_sensitive_notes(@subject_type::text, @subject_id::text)::integer AS hidden;

-- name: GetNote :one
SELECT * FROM note WHERE id = @id;

-- name: DeleteNote :execrows
DELETE FROM note WHERE id = @id;

-- A record deleted for good (the Bin) takes its notes with it.
-- name: DeleteSubjectNotes :exec
DELETE FROM note WHERE subject_type = @subject_type AND subject_id = ANY(@subject_ids::text[]);

-- Merging duplicate companies or contacts: the duplicate's notes go to the
-- record kept, sensitive ones too (app_move_subject_notes, 00164).
-- name: MoveSubjectNotes :exec
SELECT app_move_subject_notes(@subject_type::text, @from_id::text, @to_id::text);

-- Calls logged in a period (reports: each user's activity): screening calls,
-- reference checks, notes of a call, business development and update calls
-- with a client's contact, internal interviews with a candidate, and
-- meetings with a client's contact; by these authors (everyone's when none).
-- The Go side treats a full read (LIMIT) as too much to count at once.
-- name: CallNotesBetween :many
SELECT id, kind, author_id, created_at, subject_type, subject_id FROM note
WHERE kind IN ('screening', 'reference', 'call', 'bd_call', 'update_call', 'internal_interview', 'client_meeting') AND created_at >= @from_time AND created_at < @to_time
  AND (coalesce(cardinality(@author_ids::text[]), 0) = 0 OR author_id = ANY(@author_ids::text[]))
LIMIT 200000;

-- Teammates tagged with @ in a note (note_mention, 00251).
-- name: InsertMentions :exec
INSERT INTO note_mention (tenant_id, note_id, user_id)
SELECT app_current_tenant(), @note_id::text, unnest(@user_ids::text[]);

-- Who was tagged in these notes (a note the reader may not see hides its tags).
-- name: NoteMentions :many
SELECT note_id, user_id FROM note_mention WHERE note_id = ANY(@note_ids::text[]) ORDER BY note_id, created_at, user_id;

-- The notes that tag a user since then, newest first, as they may see them:
-- the start of each, to say what it is about.
-- name: MentionsOf :many
SELECT n.id, n.subject_type, n.subject_id, n.kind, left(n.body, 400)::text AS excerpt, n.sensitive, n.author_name, n.author_id, n.created_at
FROM note_mention m JOIN note n ON n.id = m.note_id
WHERE m.user_id = @user_id AND n.created_at >= @since
ORDER BY n.created_at DESC, n.id DESC LIMIT 100;
