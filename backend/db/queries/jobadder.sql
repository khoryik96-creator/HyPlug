-- Queries owned by the jobadder module (the JobAdder archive, 1.196.0). Run
-- inside a tenant-scoped transaction.

-- One run of hp jobadder-import.
-- name: StartJobadderImport :one
INSERT INTO jobadder_import (tenant_id, snapshot, source, demo)
VALUES (app_current_tenant(), @snapshot, @source, @demo)
RETURNING id;

-- name: FinishJobadderImport :exec
UPDATE jobadder_import SET counts = @counts, finished_at = now() WHERE id = @id;

-- Everyone's notes and files are in (importing.go).
-- name: JobadderImportPeopleIn :exec
UPDATE jobadder_import SET people_in_at = now() WHERE id = @id;

-- Whether an import writes people, their notes or files now (free: none; and
-- none starts to before this transaction ends), whether one was asked for on
-- the page or by MigratorX and is not done, and the last import when it
-- stopped before everyone's were in (else empty; a release, which has a row
-- here too, writes no people).
-- name: JobadderImportNow :one
SELECT pg_try_advisory_xact_lock_shared(hashtextextended('hp.jobadder-people:' || app_current_tenant(), 0))::boolean AS free,
  EXISTS (SELECT 1 FROM jobadder_transfer_run t WHERE t.action = 'import' AND t.status IN ('queued', 'running'))::boolean AS coming,
  coalesce((SELECT CASE WHEN i.people_in_at IS NULL AND i.finished_at IS NULL THEN i.id END FROM jobadder_import i
    WHERE i.snapshot <> 'hp jobadder-release' ORDER BY i.id DESC LIMIT 1), '')::text AS unfinished;

-- Whether an import, sorting or release is queued or under way: one asked for
-- on the page or by MigratorX, or one of hp's commands on the server, seen by
-- the import's lock (import_stage.go; only looked at, so that one about to
-- start is not turned away).
-- name: JobadderImportGoing :one
SELECT (EXISTS (SELECT 1 FROM jobadder_transfer_run WHERE status IN ('queued', 'running'))
  OR EXISTS (SELECT 1 FROM pg_catalog.pg_locks l CROSS JOIN (SELECT hashtextextended('hp.jobadder-import:' || app_current_tenant(), 0) AS key) k
    WHERE l.locktype = 'advisory' AND l.mode = 'ExclusiveLock' AND l.granted AND l.objsubid = 1
      AND l.database = (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = current_database())
      AND l.classid::bigint = ((k.key >> 32) & 4294967295) AND l.objid::bigint = (k.key & 4294967295)))::boolean AS going;

-- The archive people already kept, of these JobAdder ids (a batch of a run;
-- erased_at: deleted for good in HyPlug, left out).
-- name: JobadderPeopleByJobadderIDs :many
SELECT id, jobadder_id, record_sha256, candidate_id, erased_at FROM jobadder_person
WHERE jobadder_id = ANY(@jobadder_ids::text[]);

-- name: InsertJobadderPerson :one
INSERT INTO jobadder_person (tenant_id, jobadder_id, record, record_sha256, first_name, last_name, email, phone, mobile,
  current_title, current_employer, last_active_at, import_id)
VALUES (app_current_tenant(), @jobadder_id, @record, @record_sha256, @first_name, @last_name, sqlc.narg(email), sqlc.narg(phone),
  sqlc.narg(mobile), sqlc.narg(current_title), sqlc.narg(current_employer), sqlc.narg(last_active_at), @import_id)
RETURNING id;

-- A newer extraction of someone not brought into HyPlug yet (a person's
-- choice to bring them in keeps the archive row as they saw it).
-- name: UpdateJobadderPerson :execrows
UPDATE jobadder_person SET record = @record, record_sha256 = @record_sha256, first_name = @first_name, last_name = @last_name,
  email = sqlc.narg(email), phone = sqlc.narg(phone), mobile = sqlc.narg(mobile), current_title = sqlc.narg(current_title),
  current_employer = sqlc.narg(current_employer), last_active_at = sqlc.narg(last_active_at), import_id = @import_id, imported_at = now()
WHERE id = @id AND candidate_id IS NULL AND erased_at IS NULL;

-- name: SetJobadderCompensation :exec
INSERT INTO jobadder_person_compensation (person_id, tenant_id, fields, original)
VALUES (@person_id, app_current_tenant(), @fields, @original)
ON CONFLICT (person_id) DO UPDATE SET fields = excluded.fields, original = excluded.original;

-- name: DeleteJobadderCompensation :exec
DELETE FROM jobadder_person_compensation WHERE person_id = @person_id;

-- name: JobadderNotesByJobadderIDs :many
SELECT id, jobadder_id, record_sha256 FROM jobadder_note WHERE jobadder_id = ANY(@jobadder_ids::text[]);

-- name: InsertJobadderNote :one
INSERT INTO jobadder_note (tenant_id, jobadder_id, record, record_sha256, kind, subject, body, author, noted_at, import_id)
VALUES (app_current_tenant(), @jobadder_id, @record, @record_sha256, sqlc.narg(kind), sqlc.narg(subject), sqlc.narg(body),
  sqlc.narg(author), sqlc.narg(noted_at), @import_id)
RETURNING id;

-- name: UpdateJobadderNote :exec
UPDATE jobadder_note SET record = @record, record_sha256 = @record_sha256, kind = sqlc.narg(kind), subject = sqlc.narg(subject),
  body = sqlc.narg(body), author = sqlc.narg(author), noted_at = sqlc.narg(noted_at), import_id = @import_id, imported_at = now()
WHERE id = @id;

-- A note's people: links are only added (a source dropping one never
-- removes it here).
-- name: LinkJobadderNotePerson :execrows
INSERT INTO jobadder_note_person (tenant_id, note_id, person_id)
VALUES (app_current_tenant(), @note_id, @person_id)
ON CONFLICT DO NOTHING;

-- name: JobadderFilesBySourceKeys :many
SELECT id, source_key FROM jobadder_file WHERE source_key = ANY(@source_keys::text[]);

-- name: InsertJobadderFile :one
INSERT INTO jobadder_file (id, tenant_id, source_key, person_id, note_id, record_id, file_name, content_type, size_bytes, sha256, storage_key, meta, import_id)
VALUES (@id, app_current_tenant(), @source_key, sqlc.narg(person_id), sqlc.narg(note_id), sqlc.narg(record_id), @file_name, @content_type, @size_bytes, @sha256,
  @storage_key, sqlc.narg(meta), @import_id)
RETURNING id;

-- name: NewJobadderFileID :one
SELECT new_id('jaf')::text;

-- name: GetJobadderPerson :one
SELECT * FROM jobadder_person WHERE id = @id AND erased_at IS NULL;

-- Bring into HyPlug: the row held until the transaction ends (two people
-- bringing the same one in at once make one candidate).
-- name: LockJobadderPerson :one
SELECT * FROM jobadder_person WHERE id = @id AND erased_at IS NULL FOR UPDATE;

-- name: SetJobadderPersonBrought :exec
UPDATE jobadder_person SET candidate_id = @candidate_id, brought_by = @brought_by, brought_at = now(), extras_at = now() WHERE id = @id;

-- name: GetJobadderCompensation :one
SELECT fields FROM jobadder_person_compensation WHERE person_id = @person_id;

-- Their whole record, with its pay (Bring into HyPlug, as the system: what it
-- says goes behind the candidate's own candidates.compensation:read).
-- name: JobadderPersonWhole :one
SELECT original FROM jobadder_person_compensation WHERE person_id = @person_id;

-- A person's notes, newest first (the reader's notes:read decides).
-- name: JobadderPersonNotes :many
SELECT n.id, n.jobadder_id, n.kind, n.subject, n.body, n.author, n.noted_at
FROM jobadder_note n JOIN jobadder_note_person l ON l.note_id = n.id
WHERE l.person_id = @person_id
ORDER BY n.noted_at DESC NULLS LAST, n.id DESC;

-- A person's files and their notes' files (the reader's documents:read
-- decides). Each half reads its own index: an OR of the two read every file
-- of the archive for each person (140 ms of 80,000's, 1.262.0).
-- name: JobadderPersonFiles :many
SELECT f.id, f.person_id, f.note_id, f.file_name, f.content_type, f.size_bytes, f.meta, f.storage_key, f.imported_at
FROM jobadder_file f
WHERE f.id IN (SELECT o.id FROM jobadder_file o WHERE o.person_id = @person_id::text
  UNION ALL SELECT o.id FROM jobadder_note_person l JOIN jobadder_file o ON o.note_id = l.note_id WHERE l.person_id = @person_id::text)
ORDER BY f.person_id IS NULL, f.file_name, f.id;

-- name: GetJobadderFile :one
SELECT f.* FROM jobadder_file f
WHERE f.id = @id
  AND (f.person_id = @person_id::text
    OR f.note_id IN (SELECT l.note_id FROM jobadder_note_person l WHERE l.person_id = @person_id::text));

-- How many people, notes and files the archive keeps (Settings and the docs).
-- name: CountJobadderArchive :one
SELECT (SELECT count(*) FROM jobadder_person)::bigint AS people,
       (SELECT count(*) FROM jobadder_person WHERE candidate_id IS NOT NULL)::bigint AS brought;

-- Part 2 (1.196.0): companies, contacts, jobs and placements as extracted,
-- and the HyPlug records they are.
-- name: JobadderRecordsByJobadderIDs :many
SELECT r.id, r.jobadder_id, r.record_sha256, r.target_id, r.target_version, r.matched_by, r.left_out,
       r.edits, (r.set_aside_at IS NOT NULL)::boolean AS set_aside
FROM jobadder_record r
WHERE r.entity = @entity AND r.jobadder_id = ANY(@jobadder_ids::text[]);

-- name: InsertJobadderRecord :one
INSERT INTO jobadder_record (tenant_id, entity, jobadder_id, record, record_sha256, target_id, target_version, matched_by, left_out, import_id)
VALUES (app_current_tenant(), @entity, @jobadder_id, @record, @record_sha256, sqlc.narg(target_id), sqlc.narg(target_version),
  sqlc.narg(matched_by), sqlc.narg(left_out), @import_id)
RETURNING id;

-- edited_record, scored_as: worked out again from the record now kept, when
-- it is edited (the edits themselves stay: 00348). An application stays the
-- one it became, and a company or contact in HyPlug the one it is: merged into another since this run read it,
-- it is that one's (MoveJobadderTarget).
-- name: UpdateJobadderRecord :exec
UPDATE jobadder_record SET record = @record, record_sha256 = @record_sha256,
  target_id = CASE WHEN entity IN ('companies', 'contacts', 'applications') THEN coalesce(target_id, sqlc.narg(target_id)) ELSE sqlc.narg(target_id) END,
  target_version = sqlc.narg(target_version), matched_by = sqlc.narg(matched_by), left_out = sqlc.narg(left_out),
  edited_record = sqlc.narg(edited_record), scored_as = sqlc.narg(scored_as), import_id = @import_id, imported_at = now()
WHERE id = @id;

-- A record found in HyPlug's Bin before, made live since by what hangs off
-- it (its record as it was kept).
-- name: PutJobadderRecordLive :exec
UPDATE jobadder_record SET target_id = @target_id::text, matched_by = sqlc.narg(matched_by), left_out = NULL, import_id = @import_id,
  imported_at = now()
WHERE id = @id;

-- name: SetJobadderRecordPay :exec
INSERT INTO jobadder_record_pay (record_id, tenant_id, fields, original)
VALUES (@record_id, app_current_tenant(), @fields, @original)
ON CONFLICT (record_id) DO UPDATE SET fields = excluded.fields, original = excluded.original;

-- name: DeleteJobadderRecordPay :exec
DELETE FROM jobadder_record_pay WHERE record_id = @record_id;

-- The HyPlug records of some JobAdder ids (a job's contact, a placement's
-- or invoice's job): those brought over, and those only in the archive as
-- they, or what they hang off, are in HyPlug's Bin (no target).
-- name: JobadderTargets :many
SELECT jobadder_id, target_id FROM jobadder_record
WHERE entity = @entity AND jobadder_id = ANY(@jobadder_ids::text[]) AND (target_id IS NOT NULL OR left_out = 'in_bin');

-- Archive people of some JobAdder candidate ids (a placement's person).
-- name: JobadderPeopleIDs :many
SELECT id, jobadder_id, first_name, last_name FROM jobadder_person WHERE jobadder_id = ANY(@jobadder_ids::text[]) AND erased_at IS NULL;

-- name: JobadderInvoicesByJobadderIDs :many
SELECT id, jobadder_id, record_sha256, job_order_id FROM jobadder_invoice WHERE jobadder_id = ANY(@jobadder_ids::text[]);

-- name: InsertJobadderInvoice :one
INSERT INTO jobadder_invoice (tenant_id, jobadder_id, job_jobadder_id, job_order_id, record, record_sha256, invoice_number,
  invoiced_on, amount, currency, status, import_id)
VALUES (app_current_tenant(), @jobadder_id, @job_jobadder_id, sqlc.narg(job_order_id), @record, @record_sha256, sqlc.narg(invoice_number),
  sqlc.narg(invoiced_on), sqlc.narg(amount), sqlc.narg(currency), sqlc.narg(status), @import_id)
RETURNING id;

-- name: UpdateJobadderInvoice :exec
UPDATE jobadder_invoice SET job_order_id = sqlc.narg(job_order_id), record = @record, record_sha256 = @record_sha256,
  invoice_number = sqlc.narg(invoice_number), invoiced_on = sqlc.narg(invoiced_on), amount = sqlc.narg(amount),
  currency = sqlc.narg(currency), status = sqlc.narg(status), import_id = @import_id, imported_at = now()
WHERE id = @id;

-- Archive people by id, for an imported placement (who, and the live
-- candidate once brought in).
-- name: JobadderPeopleByIDs :many
SELECT id, first_name, last_name, jobadder_id, candidate_id FROM jobadder_person WHERE id = ANY(@ids::text[]) AND erased_at IS NULL;

-- The company of the transaction (the archive's own work as the system:
-- a merge or the Bin follows every archive row, whoever started it).
-- name: ArchiveTenant :one
SELECT app_current_tenant()::text;

-- A merge: the archive rows brought in as the duplicate now open the
-- candidate kept (and an undo moves exactly those back).
-- name: MoveJobadderPeopleToCandidate :many
UPDATE jobadder_person SET candidate_id = @to_id::text
WHERE candidate_id = @from_id::text AND (sqlc.narg(only_ids)::text[] IS NULL OR id = ANY(sqlc.narg(only_ids)::text[]))
RETURNING id;

-- A candidate deleted for good (the Bin): the archive people brought in as
-- them, and the stored files to remove with them: their own, and those of
-- the notes about no one else.
-- name: JobadderPeopleOfCandidate :many
SELECT id FROM jobadder_person WHERE candidate_id = @candidate_id::text;

-- Those still in the archive with one of a candidate's emails or their
-- LinkedIn profile (by_address), or one of their phones, in JobAdder or
-- accepted from their CV (the names are compared in Go).
-- name: JobadderPeopleLike :many
WITH their AS MATERIALIZED (
  SELECT ARRAY(SELECT app_jobadder_phone_key(x) FROM unnest(@phones::text[]) x) AS phone_keys
), by_cv AS MATERIALIZED (
  SELECT f.person_id, f.field FROM jobadder_cv_fix f
  WHERE f.state = 'accepted' AND ((f.field = 'email' AND lower(f.cv_value) = ANY(@emails::text[]))
    OR (f.field = 'phone' AND app_jobadder_phone_key(f.cv_value) = ANY((SELECT phone_keys FROM their)::text[])))
)
SELECT p.id, p.jobadder_id, p.first_name, p.last_name, p.email, p.phone, p.mobile, p.linkedin_key,
  (coalesce(p.email_key = ANY(@emails::text[]), false) OR coalesce(p.linkedin_key = nullif(@profile::text, ''), false)
    OR p.id IN (SELECT person_id FROM by_cv WHERE field = 'email'))::boolean AS by_address
FROM jobadder_person p
WHERE p.candidate_id IS NULL AND p.erased_at IS NULL
  AND (p.email_key = ANY(@emails::text[]) OR p.linkedin_key = nullif(@profile::text, '')
    OR p.phone_key = ANY((SELECT phone_keys FROM their)::text[]) OR p.mobile_key = ANY((SELECT phone_keys FROM their)::text[])
    OR p.id = ANY(ARRAY(SELECT person_id FROM by_cv)))
ORDER BY p.id LIMIT 1000;

-- name: JobadderFilesToErase :many
SELECT f.storage_key FROM jobadder_file f
WHERE f.person_id = ANY(@person_ids::text[])
   OR f.note_id IN (SELECT l.note_id FROM jobadder_note_person l WHERE l.person_id = ANY(@person_ids::text[])
                    AND NOT EXISTS (SELECT 1 FROM jobadder_note_person o WHERE o.note_id = l.note_id AND NOT o.person_id = ANY(@person_ids::text[])));

-- Their notes about no one else go (their files with them); the notes also
-- about others stay, without them.
-- name: DeleteJobadderNotesOnlyAbout :exec
DELETE FROM jobadder_note n
WHERE n.id IN (SELECT l.note_id FROM jobadder_note_person l WHERE l.person_id = ANY(@person_ids::text[]))
  AND NOT EXISTS (SELECT 1 FROM jobadder_note_person o WHERE o.note_id = n.id AND NOT o.person_id = ANY(@person_ids::text[]));

-- name: UnlinkJobadderNotePeople :exec
DELETE FROM jobadder_note_person WHERE person_id = ANY(@person_ids::text[]);

-- name: DeleteJobadderFilesOfPeople :exec
DELETE FROM jobadder_file WHERE person_id = ANY(@person_ids::text[]);

-- name: DeleteJobadderCompensations :exec
DELETE FROM jobadder_person_compensation WHERE person_id = ANY(@person_ids::text[]);

-- The row stays, emptied, keyed by the JobAdder id: a later import leaves
-- them out.
-- name: EraseJobadderPeople :exec
UPDATE jobadder_person SET record = '{}', record_sha256 = encode(sha256('{}'::bytea), 'hex'), first_name = '', last_name = '',
  email = NULL, phone = NULL, mobile = NULL, current_title = NULL, current_employer = NULL, last_active_at = NULL, erased_at = now()
WHERE id = ANY(@person_ids::text[]);

-- Who these candidates are in the archive they were brought in from (made or joined; those never: left out), and when they
-- were: someone it made was not met the day they came in (who is worth a call again for a job, 1.278.0).
-- name: ArchivePeopleOfCandidates :many
SELECT candidate_id::text AS candidate_id, id, brought_at::timestamptz AS brought_at FROM jobadder_person
WHERE candidate_id = ANY(@candidate_ids::text[]);
