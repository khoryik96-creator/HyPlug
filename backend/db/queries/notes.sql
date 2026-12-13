-- Queries owned by the notes module. Run inside a tenant-scoped transaction:
-- row-level security limits every query to the current tenant, and sensitive
-- notes to users with notes.sensitive:read.

-- name: InsertNote :one
INSERT INTO note (tenant_id, subject_type, subject_id, kind, body, sensitive, author_id, author_name)
VALUES (app_current_tenant(), @subject_type, @subject_id, @kind, @body, @sensitive, app_current_user(), @author_name)
RETURNING *;

-- name: ListNotes :many
SELECT * FROM note WHERE subject_type = @subject_type AND subject_id = @subject_id ORDER BY id DESC LIMIT 500;

-- A record's notes since a moment that are not sensitive (never a call's
-- transcript), newest first: what the assistant's Catch me up reads (1.189.0).
-- name: RecentPlainNotes :many
SELECT id, kind, body, created_at FROM note
WHERE subject_type = @subject_type AND subject_id = @subject_id AND NOT sensitive AND kind <> 'transcript'
  AND created_at >= @since
ORDER BY created_at DESC, id DESC
LIMIT @max_rows::integer;

-- name: HiddenSensitiveNotes :one
SELECT app_hidden_sensitive_notes(@subject_type::text, @subject_id::text)::integer AS hidden;

-- name: GetNote :one
SELECT * FROM note WHERE id = @id;

-- Edits adding reminders (/date, 1.184.1) take turns on the note, so a day
-- is set once and a note never reminds of more than 5, however many save it
-- at the same moment; none when it was deleted meanwhile.
-- name: LockNote :one
SELECT id FROM note WHERE id = @id FOR UPDATE;

-- An edit in place (1.156.0): what was written, by whom and when; never its
-- kind, created_at, writer or record (the dashboard's counts stay). Only from
-- the version read: none updated means someone else saved first.
-- name: EditNote :one
UPDATE note SET body = @body, version = version + 1, edited_at = now(), edited_by = app_current_user(), edited_by_name = @edited_by_name
WHERE id = @id AND version = @version
RETURNING *;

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
-- meetings with a client's contact; by these people (everyone's when none):
-- written by one of them, or one of them joined it (note_attendee, 1.155.0),
-- with everyone who joined, so each is credited.
-- The Go side treats a full read (LIMIT) as too much to count at once.
-- name: CallNotesBetween :many
SELECT n.id, n.kind, n.author_id, n.created_at, n.subject_type, n.subject_id,
  coalesce((SELECT array_agg(a.user_id ORDER BY a.position, a.user_id) FROM note_attendee a WHERE a.note_id = n.id), '{}')::text[] AS attendee_ids
FROM note n
WHERE n.kind IN ('screening', 'reference', 'call', 'bd_call', 'update_call', 'internal_interview', 'client_meeting') AND n.created_at >= @from_time AND n.created_at < @to_time
  AND (coalesce(cardinality(@author_ids::text[]), 0) = 0 OR n.author_id = ANY(@author_ids::text[])
       OR EXISTS (SELECT 1 FROM note_attendee a WHERE a.note_id = n.id AND a.user_id = ANY(@author_ids::text[])))
LIMIT 200000;

-- Teammates tagged with @ in a note (note_mention, 00251).
-- Who tagged them: the writer, or whoever tagged them in an edit (00273).
-- name: InsertMentions :exec
INSERT INTO note_mention (tenant_id, note_id, user_id, tagged_by, tagged_by_name)
SELECT app_current_tenant(), @note_id::text, unnest(@user_ids::text[]), sqlc.narg(tagged_by)::text, sqlc.narg(tagged_by_name)::text;

-- Who was tagged in these notes (a note the reader may not see hides its tags).
-- name: NoteMentions :many
SELECT note_id, user_id FROM note_mention WHERE note_id = ANY(@note_ids::text[]) ORDER BY note_id, created_at, user_id;

-- The notes that tag a user since then, newest first, as they may see them:
-- the start of each, to say what it is about. Since when they were tagged:
-- someone tagged in an edit of an older note is told then (1.156.0), by whoever
-- tagged them (the note's writer for tags from before 00273).
-- name: MentionsOf :many
SELECT n.id, n.subject_type, n.subject_id, n.kind, left(n.body, 400)::text AS excerpt, n.sensitive,
  coalesce(m.tagged_by_name, n.author_name)::text AS tagged_by_name, coalesce(m.tagged_by, n.author_id)::text AS tagged_by, m.created_at
FROM note_mention m JOIN note n ON n.id = m.note_id
WHERE m.user_id = @user_id AND m.created_at >= @since
ORDER BY m.created_at DESC, n.id DESC LIMIT 100;

-- Taken out of a note's tags in an edit (1.156.0).
-- name: DeleteMentions :exec
DELETE FROM note_mention WHERE note_id = @note_id AND user_id = ANY(@user_ids::text[]);

-- Who else joined a client meeting or internal interview (note_attendee,
-- 1.155.0): each is credited with it as its writer is.
-- name: InsertAttendees :exec
INSERT INTO note_attendee (tenant_id, note_id, user_id, position)
SELECT app_current_tenant(), @note_id::text, u.id, u.n FROM unnest(@user_ids::text[]) WITH ORDINALITY AS u(id, n);

-- name: DeleteAttendees :exec
DELETE FROM note_attendee WHERE note_id = @note_id;

-- Who joined these notes, in the order they were listed (a note the reader
-- may not see hides who joined it).
-- name: NoteAttendees :many
SELECT note_id, user_id FROM note_attendee WHERE note_id = ANY(@note_ids::text[]) ORDER BY note_id, position, user_id;

-- The file a reference check was recorded from (note_file, 1.158.0): a
-- document on the candidate's CV and files, linked by id.
-- name: InsertNoteFile :exec
INSERT INTO note_file (tenant_id, note_id, document_id, file_name)
VALUES (app_current_tenant(), @note_id, @document_id, @file_name);

-- The files of these notes (a note the reader may not see hides its file).
-- name: NoteFiles :many
SELECT note_id, document_id, file_name FROM note_file WHERE note_id = ANY(@note_ids::text[]);

-- A candidate merge that can be undone for 30 days (1.192.0): the notes about
-- candidate from_id go to to_id (only only_ids when given, as an undo puts
-- back what the merge moved), sensitive ones too, returning those moved.
-- name: MoveCandidateNotesNoted :many
SELECT x::text AS id FROM app_move_candidate_notes(@from_id::text, @to_id::text, sqlc.narg(only_ids)::text[]) AS x;
