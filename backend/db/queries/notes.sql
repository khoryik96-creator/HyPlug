-- Queries owned by the notes module. Run inside a tenant-scoped transaction:
-- row-level security limits every query to the current tenant, and sensitive
-- notes to users with notes.sensitive:read.

-- A note copied from elsewhere (imported_from: Bring into HyPlug from
-- JobAdder) keeps the date it was written there, if it had one and it is not
-- still to come, with an id made from that date (new_id_at) so it sorts there.
-- name: InsertNote :one
INSERT INTO note (id, tenant_id, subject_type, subject_id, kind, body, sensitive, author_id, author_name, outcome, job_brief, imported_from, save_key, save_print, created_at)
VALUES (CASE WHEN sqlc.narg(written_at)::timestamptz IS NULL THEN new_id('note') ELSE new_id_at('note', least(sqlc.narg(written_at)::timestamptz, now())) END,
  app_current_tenant(), @subject_type, @subject_id, @kind, @body, @sensitive, coalesce(sqlc.narg(author_id)::text, app_current_user()), @author_name, sqlc.narg(outcome),
  @job_brief, sqlc.narg(imported_from), sqlc.narg(save_key), sqlc.narg(save_print), least(sqlc.narg(written_at)::timestamptz, now()))
RETURNING *;

-- A call's form names each call it saves (save_key, 00337), so one sent again
-- is kept once: saves under one name take turns, and the one kept is found.
-- name: TakeNoteSaveKey :exec
SELECT pg_advisory_xact_lock(hashtextextended('note save ' || app_current_tenant() || ' ' || app_current_user() || ' ' || @save_key::text, 0));

-- name: NoteSavedUnder :one
SELECT * FROM note WHERE save_key = @save_key::text AND author_id = app_current_user();

-- name: ListNotes :many
SELECT * FROM note WHERE subject_type = @subject_type AND subject_id = @subject_id ORDER BY id DESC LIMIT 500;

-- A record's notes since a moment that are not sensitive (never a call's
-- transcript), newest first: what the assistant's Catch me up reads (1.189.0).
-- Never one copied from JobAdder: history, not what happened since.
-- name: RecentPlainNotes :many
SELECT id, kind, body, created_at, outcome FROM note
WHERE subject_type = @subject_type AND subject_id = @subject_id AND NOT sensitive AND kind <> 'transcript'
  AND imported_from IS NULL AND created_at >= @since
ORDER BY created_at DESC, id DESC
LIMIT @max_rows::integer;

-- name: HiddenSensitiveNotes :one
SELECT app_hidden_sensitive_notes(@subject_type::text, @subject_id::text)::integer AS hidden;

-- name: GetNote :one
SELECT * FROM note WHERE id = @id;

-- The calls tagged Job brief (1.308.0) on these contacts, and of these notes
-- those still tagged, whichever contact they are on: a job's own are never
-- cut off by the limit.
-- name: JobBriefCalls :many
SELECT * FROM note
 WHERE job_brief AND (subject_id = ANY(@contact_ids::text[]) OR id = ANY(@note_ids::text[]))
 ORDER BY (id = ANY(@note_ids::text[])) DESC, id DESC LIMIT 200;

-- Edits adding reminders (/date, 1.184.1) take turns on the note, so a day
-- is set once and a note never reminds of more than 5, however many save it
-- at the same moment; none when it was deleted meanwhile.
-- name: LockNote :one
SELECT id FROM note WHERE id = @id FOR UPDATE;

-- An edit in place (1.156.0): what was written, how a call ended (1.195.0),
-- by whom and when; never its kind, created_at, writer or record (the
-- dashboard's counts stay). Only from the version read: none updated means
-- someone else saved first. Its tag Job brief alone (1.308.0) is no edit of
-- what was written: it does not say it was edited.
-- name: EditNote :one
UPDATE note SET body = @body, outcome = sqlc.narg(outcome), job_brief = @job_brief, version = version + 1,
  edited_at = CASE WHEN @brief_only::boolean THEN edited_at ELSE now() END,
  edited_by = CASE WHEN @brief_only::boolean THEN edited_by ELSE app_current_user() END,
  edited_by_name = CASE WHEN @brief_only::boolean THEN edited_by_name ELSE @edited_by_name::text END
WHERE id = @id AND version = @version
RETURNING *;

-- name: DeleteNote :execrows
DELETE FROM note WHERE id = @id;

-- A record deleted for good (the Bin) takes its notes with it. Which they
-- were: a reminder's placeholder on the calendar goes too (1.253.13).
-- name: DeleteSubjectNotes :many
DELETE FROM note WHERE subject_type = @subject_type AND subject_id = ANY(@subject_ids::text[]) RETURNING id;

-- Keeps a note until the transaction ends (its delete waits), for what is made
-- to go with it. Read for the whole company (the app compares its writer).
-- name: HoldNote :one
SELECT author_id FROM note WHERE id = @id FOR KEY SHARE;

-- Merging duplicate companies or contacts: the duplicate's notes go to the
-- record kept, sensitive ones too (app_move_subject_notes, 00164).
-- name: MoveSubjectNotes :exec
SELECT app_move_subject_notes(@subject_type::text, @from_id::text, @to_id::text);

-- Calls logged in a period (reports: each user's activity): screening calls,
-- reference checks, notes of a call, business development and update calls
-- with a client's contact, internal interviews with a candidate, and
-- meetings with a client's contact; by these people (everyone's when none):
-- written by one of them, or one of them joined it (note_attendee, 1.155.0),
-- with everyone who joined, so each is credited. Never a note copied from
-- JobAdder: history, not what anyone here did.
-- The Go side treats a full read (LIMIT) as too much to count at once.
-- name: CallNotesBetween :many
SELECT n.id, n.kind, n.author_id, n.created_at, n.subject_type, n.subject_id,
  coalesce((SELECT array_agg(a.user_id ORDER BY a.position, a.user_id) FROM note_attendee a WHERE a.note_id = n.id), '{}')::text[] AS attendee_ids
FROM note n
WHERE n.kind IN ('screening', 'reference', 'call', 'bd_call', 'update_call', 'internal_interview', 'client_meeting') AND n.created_at >= @from_time AND n.created_at < @to_time
  AND n.imported_from IS NULL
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
-- tagged them (the note's writer for tags from before 00273). answered: they
-- replied under it since (1.305.0).
-- name: MentionsOf :many
SELECT n.id, n.subject_type, n.subject_id, n.kind, left(n.body, 400)::text AS excerpt, n.sensitive,
  coalesce(m.tagged_by_name, n.author_name)::text AS tagged_by_name, coalesce(m.tagged_by, n.author_id)::text AS tagged_by, m.created_at,
  EXISTS (SELECT 1 FROM note_reply r WHERE r.note_id = n.id AND r.author_id = m.user_id AND r.created_at > m.created_at)::boolean AS answered
FROM note_mention m JOIN note n ON n.id = m.note_id
WHERE m.user_id = @user_id AND m.created_at >= @since
ORDER BY m.created_at DESC, n.id DESC LIMIT 100;

-- The client meetings and internal interviews a colleague listed a user on as
-- having joined since then, newest first, as they may see them (1.296.0).
-- Never one they listed themselves on, nor one from before 00381 (nobody is
-- told of old meetings). One that also tags them with @, in the same save or
-- since, is left out: that tells them already.
-- name: JoinedSince :many
SELECT n.id, n.subject_type, n.subject_id, n.kind, left(n.body, 400)::text AS excerpt, n.sensitive, a.added_by_name::text AS added_by_name, a.created_at
FROM note_attendee a JOIN note n ON n.id = a.note_id
WHERE a.user_id = @user_id AND a.created_at >= @since AND a.added_by_name IS NOT NULL AND a.added_by IS DISTINCT FROM a.user_id
  AND NOT EXISTS (SELECT 1 FROM note_mention m WHERE m.note_id = a.note_id AND m.user_id = a.user_id AND m.created_at >= a.created_at)
ORDER BY a.created_at DESC, n.id DESC LIMIT 100;

-- What some notes are on now (a merged record's notes are on the one kept),
-- and who tagged the user there last, in the note or in a reply under it
-- (reply_id, 1.305.0; none: no longer tagged), as the user may see them: the
-- Today list's Archive (1.259.0).
-- name: NotesTagging :many
WITH tag AS (
  SELECT m.note_id, coalesce(m.tagged_by_name, n.author_name) AS tagged_by_name, coalesce(m.tagged_by, n.author_id) AS tagged_by, ''::text AS reply_id, m.created_at
  FROM note_mention m JOIN note n ON n.id = m.note_id WHERE m.user_id = @user_id AND m.note_id = ANY(@ids::text[])
  UNION ALL
  SELECT r.note_id, m.tagged_by_name, m.tagged_by, r.id, m.created_at
  FROM note_reply_mention m JOIN note_reply r ON r.id = m.reply_id WHERE m.user_id = @user_id AND r.note_id = ANY(@ids::text[])
), newest AS (
  SELECT DISTINCT ON (note_id) note_id, tagged_by_name, tagged_by, reply_id FROM tag ORDER BY note_id, created_at DESC, reply_id DESC
)
SELECT n.id, n.subject_type, n.subject_id, coalesce(t.tagged_by_name, '')::text AS tagged_by_name, coalesce(t.tagged_by, '')::text AS tagged_by,
  coalesce(t.reply_id, '')::text AS reply_id
FROM note n LEFT JOIN newest t ON t.note_id = n.id
WHERE n.id = ANY(@ids::text[]);

-- Taken out of a note's tags in an edit (1.156.0).
-- name: DeleteMentions :exec
DELETE FROM note_mention WHERE note_id = @note_id AND user_id = ANY(@user_ids::text[]);

-- Who else joined a client meeting or internal interview (note_attendee,
-- 1.155.0): each is credited with it as its writer is, and told by whoever
-- listed them (00381). user_ids is everyone in the order listed; those in
-- kept are on it already and were told then: they stay as they are.
-- name: InsertAttendees :exec
INSERT INTO note_attendee (tenant_id, note_id, user_id, position, added_by, added_by_name)
SELECT app_current_tenant(), @note_id::text, u.id, u.n, sqlc.narg(added_by)::text, @added_by_name::text
FROM unnest(@user_ids::text[]) WITH ORDINALITY AS u(id, n)
WHERE NOT u.id = ANY(coalesce(@kept::text[], '{}'));

-- The order they are listed in now, for those who were on it already.
-- name: OrderAttendees :exec
UPDATE note_attendee a SET position = u.n FROM unnest(@user_ids::text[]) WITH ORDINALITY AS u(id, n)
WHERE a.note_id = @note_id AND a.user_id = u.id AND a.position <> u.n;

-- Taken off a note's list of who joined.
-- name: DeleteAttendees :exec
DELETE FROM note_attendee WHERE note_id = @note_id AND user_id = ANY(@user_ids::text[]);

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

-- Call outcomes (1.195.0) learned from: a company's calls with a candidate
-- or a client's contact saved with an outcome, newest first. Never a
-- sensitive note (nor so a whole call as recorded, always sensitive); the
-- Go side leaves out records in the Bin and candidates who withdrew consent.
-- name: OutcomeExamples :many
SELECT id, subject_type, subject_id, outcome::text AS outcome, body, created_at FROM note
WHERE outcome IS NOT NULL AND NOT sensitive AND kind IN ('screening', 'call', 'update_call', 'bd_call')
  AND subject_type IN ('candidate', 'contact')
ORDER BY created_at DESC, id DESC
LIMIT @max_rows::integer;

-- An outcome suggested while a call is saved (call_outcome_suggestion,
-- 00302): for whoever asked, an hour.
-- name: InsertOutcomeSuggestion :one
INSERT INTO call_outcome_suggestion (tenant_id, created_by) VALUES (app_current_tenant(), app_current_user()) RETURNING id;

-- name: MyOutcomeSuggestion :one
SELECT * FROM call_outcome_suggestion WHERE id = @id AND created_by = app_current_user();

-- name: LockOutcomeSuggestion :one
SELECT * FROM call_outcome_suggestion WHERE id = @id FOR UPDATE;

-- name: FinishOutcomeSuggestion :exec
UPDATE call_outcome_suggestion SET status = @status, outcome = sqlc.narg(outcome), finished_at = now() WHERE id = @id;

-- name: DeleteOldOutcomeSuggestions :exec
DELETE FROM call_outcome_suggestion WHERE created_at < now() - interval '1 hour';

-- The outcome model learned (call_outcome_model, 00302: the whole server's,
-- written only through its functions); no row before the first gather.
-- name: OutcomeModel :one
SELECT * FROM call_outcome_model;

-- name: OutcomeGathered :exec
SELECT call_outcome_gathered(@examples::integer, @enough::boolean);

-- name: SaveOutcomeModel :exec
SELECT call_outcome_model_save(sqlc.narg(model)::text, @labels::text[], @weights::real[], @bias::real[],
  @learned::integer, @held_out::integer, sqlc.narg(accuracy)::real, sqlc.narg(baseline)::real, @active::boolean);

-- When the next gather is due; no row when one is already queued (other
-- than the running job asking).
-- name: OutcomeGatherDue :one
SELECT due::timestamptz FROM (SELECT call_outcome_gather_due(sqlc.narg(running)::text) AS due) d WHERE due IS NOT NULL;

-- Every company on the server, by id (the first made first).
-- name: OutcomeTenants :many
SELECT t::text AS id FROM call_outcome_tenants() t;
-- A candidate merge that can be undone for 30 days (1.192.0): the notes about
-- candidate from_id go to to_id (only only_ids when given, as an undo puts
-- back what the merge moved), sensitive ones too, returning those moved.
-- name: MoveCandidateNotesNoted :many
SELECT x::text AS id FROM app_move_candidate_notes(@from_id::text, @to_id::text, sqlc.narg(only_ids)::text[]) AS x;

-- A full call's summary (call_summary, 00310): only with its note (a reader
-- who may not see the note sees no summary). Asking again (a call saved
-- before summaries, or one that failed) starts the next run; one being
-- written or written already stays as it is (none returned).
-- name: AskCallSummary :one
INSERT INTO call_summary (tenant_id, note_id, status, asked_by)
VALUES (app_current_tenant(), @note_id, 'writing', app_current_user())
ON CONFLICT (note_id) DO UPDATE SET run = call_summary.run + 1, status = 'writing', sections = NULL, error = NULL,
  model = NULL, asked_by = app_current_user(), asked_at = now(), written_at = NULL
WHERE call_summary.status = 'failed'
RETURNING *;

-- name: CallSummaries :many
SELECT * FROM call_summary WHERE note_id = ANY(@note_ids::text[]);

-- name: LockCallSummary :one
SELECT * FROM call_summary WHERE note_id = @note_id FOR UPDATE;

-- name: FinishCallSummary :exec
UPDATE call_summary SET status = @status, sections = sqlc.narg(sections), error = sqlc.narg(error), model = sqlc.narg(model), written_at = now()
WHERE note_id = @note_id AND run = @run AND status = 'writing';

-- The newest note of being in touch with each of these candidates, contacts or companies (who is worth a call again for a
-- job, 1.278.0; the lists' Last contact, 1.287.0): the kinds the candidate page's Last contact counts, and a business
-- development call; one copied from JobAdder by its date there.
-- name: LastContactNotes :many
SELECT DISTINCT ON (subject_id) subject_id, kind, created_at AS at FROM note
WHERE subject_type = @subject_type AND subject_id = ANY(@subject_ids::text[])
  AND kind IN ('general', 'screening', 'call', 'bd_call', 'update_call', 'whatsapp', 'interview', 'internal_interview', 'client_meeting')
ORDER BY subject_id, created_at DESC, id DESC;

-- Those of a kind someone was in touch with since then (the lists' "quiet for" filter, 1.288.0): the same kinds of note.
-- name: InTouchSince :many
SELECT DISTINCT subject_id FROM note
WHERE subject_type = @subject_type AND created_at >= @since AND kind IN ('general', 'screening', 'call', 'bd_call', 'update_call', 'whatsapp', 'interview', 'internal_interview', 'client_meeting');

-- Replies under a note (note_reply, 00386, 1.305.0): each is seen, changed and
-- told of only by those who may see its note (row-level security). Its time is
-- when it is written, not when its transaction began: one that waited for a
-- colleague's (LockReplies) comes after it.
-- name: InsertReply :one
INSERT INTO note_reply (tenant_id, note_id, body, author_id, author_name, created_at)
VALUES (app_current_tenant(), @note_id, @body, app_current_user(), @author_name, clock_timestamp()) RETURNING *;

-- name: CountReplies :one
SELECT count(*)::integer AS replies FROM note_reply WHERE note_id = @note_id;

-- Oldest first, as a conversation is read.
-- name: NoteReplies :many
SELECT * FROM note_reply WHERE note_id = ANY(@note_ids::text[]) ORDER BY note_id, created_at, id;

-- name: GetReply :one
SELECT * FROM note_reply WHERE id = @id AND note_id = @note_id;

-- Only from the version read: none updated means someone else saved first.
-- name: EditReply :one
UPDATE note_reply SET body = @body, version = version + 1, edited_at = now(), edited_by = app_current_user(), edited_by_name = @edited_by_name::text
WHERE id = @id AND version = @version
RETURNING *;

-- name: DeleteReply :execrows
DELETE FROM note_reply WHERE id = @id;

-- Teammates tagged with @ in a reply (note_reply_mention, 00386), all at the
-- moment it is written, as InsertReply.
-- name: InsertReplyMentions :exec
INSERT INTO note_reply_mention (tenant_id, reply_id, user_id, tagged_by, tagged_by_name, created_at)
SELECT app_current_tenant(), @reply_id::text, unnest(@user_ids::text[]), app_current_user(), @tagged_by_name::text, (SELECT clock_timestamp());

-- name: ReplyMentions :many
SELECT reply_id, user_id FROM note_reply_mention WHERE reply_id = ANY(@reply_ids::text[]) ORDER BY reply_id, created_at, user_id;

-- name: DeleteReplyMentions :exec
DELETE FROM note_reply_mention WHERE reply_id = @reply_id AND user_id = ANY(@user_ids::text[]);

-- The replies that tag a user since then, newest first, as MentionsOf has the
-- notes that do.
-- name: ReplyMentionsOf :many
SELECT r.id AS reply_id, n.id AS note_id, n.subject_type, n.subject_id, n.kind, left(r.body, 400)::text AS excerpt, n.sensitive,
  m.tagged_by_name, m.tagged_by, m.created_at,
  EXISTS (SELECT 1 FROM note_reply mine WHERE mine.note_id = n.id AND mine.author_id = m.user_id AND mine.created_at > m.created_at)::boolean AS answered
FROM note_reply_mention m JOIN note_reply r ON r.id = m.reply_id JOIN note n ON n.id = r.note_id
WHERE m.user_id = @user_id AND m.created_at >= @since
ORDER BY m.created_at DESC, r.id DESC LIMIT 100;

-- One reply to a note at a time (the lock ends with the transaction): each
-- sees those before it, so that whoever replied a moment earlier is told of it.
-- name: LockReplies :exec
SELECT pg_advisory_xact_lock(hashtextextended('note replies ' || app_current_tenant() || ' ' || @note_id::text, 0));

-- Who is told of a reply: whoever is in its note's conversation as it comes.
-- They wrote the note (not only brought it in from JobAdder), are tagged in
-- it, joined its meeting, or replied or were tagged in a reply before.
-- name: TellOfReply :exec
INSERT INTO note_reply_told (tenant_id, reply_id, user_id)
SELECT app_current_tenant(), @reply_id::text, p.user_id FROM (
  SELECT n.author_id AS user_id FROM note n WHERE n.id = @note_id::text AND n.imported_from IS NULL
  UNION SELECT t.user_id FROM note_mention t WHERE t.note_id = @note_id::text
  UNION SELECT a.user_id FROM note_attendee a WHERE a.note_id = @note_id::text
  UNION SELECT r.author_id FROM note_reply r WHERE r.note_id = @note_id::text
  UNION SELECT m.user_id FROM note_reply_mention m JOIN note_reply e ON e.id = m.reply_id WHERE e.note_id = @note_id::text
) p WHERE p.user_id <> app_current_user();

-- The replies a user was told of since then, and those that tag them, newest
-- first, as they may see them now. own_note: under a note they wrote;
-- answered: they replied since.
-- name: RepliesTo :many
SELECT r.id AS reply_id, n.id AS note_id, n.subject_type, n.subject_id, left(r.body, 400)::text AS excerpt, n.sensitive, r.author_id, r.author_name, r.created_at,
  (n.author_id = @user_id::text AND n.imported_from IS NULL)::boolean AS own_note,
  EXISTS (SELECT 1 FROM note_reply mine WHERE mine.note_id = n.id AND mine.author_id = @user_id::text AND mine.created_at > r.created_at)::boolean AS answered
FROM ((SELECT t.reply_id FROM note_reply_told t WHERE t.user_id = @user_id::text AND t.created_at >= @since ORDER BY t.created_at DESC LIMIT 200)
  UNION (SELECT m.reply_id FROM note_reply_mention m WHERE m.user_id = @user_id::text AND m.created_at >= @since ORDER BY m.created_at DESC LIMIT 200)) x
JOIN note_reply r ON r.id = x.reply_id JOIN note n ON n.id = r.note_id
WHERE r.author_id <> @user_id::text
ORDER BY r.created_at DESC, r.id DESC;

-- What was replied since a moment under a record's notes that are not
-- sensitive (a whole recorded call always is), newest first: for Catch me up,
-- as RecentPlainNotes. Under one copied from JobAdder too: the reply is new.
-- name: RecentPlainReplies :many
SELECT r.id, n.kind, r.body, r.created_at FROM note_reply r JOIN note n ON n.id = r.note_id
WHERE n.subject_type = @subject_type AND n.subject_id = @subject_id AND NOT n.sensitive AND r.created_at >= @since
ORDER BY r.created_at DESC, r.id DESC
LIMIT @max_rows::integer;
