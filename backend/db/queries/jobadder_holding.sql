-- The jobadder module's archive as a holding area (1.205.0): records held
-- by hp jobadder-import -archive-only and released by hp jobadder-release,
-- the archive's list with who is in HyPlug already, JobAdder's own
-- duplicates, bulk Bring into HyPlug, and hp jobadder-clear. Run inside a
-- tenant-scoped transaction.

-- name: GetJobadderHold :one
SELECT held_since FROM jobadder_hold;

-- name: SetJobadderHold :exec
INSERT INTO jobadder_hold (tenant_id) VALUES (app_current_tenant()) ON CONFLICT (tenant_id) DO NOTHING;

-- name: EndJobadderHold :exec
DELETE FROM jobadder_hold;

-- How many records of each kind are held. Contacts kept back by an
-- earlier triage count too: a release may take them. Not those someone
-- left out of Make live.
-- name: CountJobadderHeld :many
SELECT r.entity, count(*)::int AS held FROM jobadder_record r
WHERE (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
  AND r.set_aside_at IS NULL
GROUP BY r.entity;

-- The next held records of a kind (after_id: the last of the batch before),
-- with the whole record as extracted when its pay was kept apart; with
-- live, the records of the kind made live instead (a release gives jobs
-- the contacts it made live). Never those someone left out of Make live.
-- chosen_run: only the records that run was asked to make live ("": all).
-- name: JobadderHeldRecords :many
SELECT r.id, r.jobadder_id, r.record, r.record_sha256, r.target_id, r.target_version, r.matched_by, r.left_out,
       r.edits, p.fields AS pay_fields, p.original AS pay_original
FROM jobadder_record r LEFT JOIN jobadder_record_pay p ON p.record_id = r.id
WHERE r.entity = @entity AND r.id > @after_id::text AND CASE WHEN @live::boolean THEN r.target_id IS NOT NULL AND r.left_out IS NULL
  ELSE (r.left_out = 'held' OR (@with_triaged::boolean AND r.left_out = 'triaged'))
    AND r.set_aside_at IS NULL
    AND (@chosen_run::text = '' OR EXISTS (SELECT 1 FROM jobadder_transfer_run_record c WHERE c.run_id = @chosen_run::text AND c.record_id = r.id)) END
ORDER BY r.id
LIMIT @row_limit;

-- The JobAdder jobs of invoices on no job yet.
-- name: JobadderUnlinkedInvoiceJobs :many
SELECT DISTINCT job_jobadder_id FROM jobadder_invoice WHERE job_order_id IS NULL ORDER BY job_jobadder_id;

-- name: CountJobadderInvoicesOnNoJob :one
SELECT count(*)::int FROM jobadder_invoice WHERE job_order_id IS NULL;

-- name: LinkJobadderInvoices :execrows
UPDATE jobadder_invoice SET job_order_id = @job_order_id::text
WHERE job_jobadder_id = @job_jobadder_id AND job_order_id IS NULL;

-- The archive's list (not brought in yet), most recently active first:
-- everyone, or every word in the name or email, or the phone's digits.
-- The CV check (1.206.0): someone whose name their résumé fixed is found by
-- either name (cv_name: the CV's); once brought in (a candidate, found there
-- by the CV's), a search by words still finds them by JobAdder's own.
-- name: ListJobadderPeople :many
SELECT p.id, p.jobadder_id, p.first_name, p.last_name, p.email, p.phone, p.mobile, p.current_title, p.current_employer, p.last_active_at,
       p.email_key, p.linkedin_key, p.phone_key, p.mobile_key, f.cv_value AS cv_name, p.candidate_id
FROM jobadder_person p
LEFT JOIN jobadder_cv_fix f ON f.person_id = p.id AND f.field = 'name' AND f.state = 'accepted'
WHERE p.erased_at IS NULL
  AND ((p.candidate_id IS NULL
        AND ((cardinality(@words::text[]) = 0 AND @digits::text = '')
          OR (cardinality(@words::text[]) > 0
              AND (p.search_text LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w))
                   OR f.cv_key LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w))))
          OR (@digits::text <> '' AND p.phone_digits LIKE '%' || @digits::text || '%')))
    OR (p.candidate_id IS NOT NULL AND f.person_id IS NOT NULL AND cardinality(@words::text[]) > 0
        AND app_normalize_text(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w))
        -- Their CV's name finds the candidate itself: listed here only for JobAdder's.
        AND NOT f.cv_key LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w))))
ORDER BY p.last_active_at DESC NULLS LAST, p.id
OFFSET @row_offset LIMIT @row_limit;

-- Archive people of these ids, with their keys.
-- name: JobadderPeopleKeys :many
SELECT id, jobadder_id, first_name, last_name, email, phone, mobile, current_title, current_employer, last_active_at,
       email_key, linkedin_key, phone_key, mobile_key, candidate_id
FROM jobadder_person WHERE id = ANY(@ids::text[]) AND erased_at IS NULL;

-- Archive people with one of these emails, LinkedIn profiles or phones
-- (JobAdder's own duplicates; the names are compared in Go), brought in or
-- not, at most a thousand.
-- name: JobadderPeopleAlike :many
SELECT id, jobadder_id, first_name, last_name, email_key, linkedin_key, phone_key, mobile_key, candidate_id
FROM jobadder_person
WHERE erased_at IS NULL
  AND (email_key = ANY(@emails::text[]) OR linkedin_key = ANY(@linkedins::text[])
    OR phone_key = ANY(@phones::text[]) OR mobile_key = ANY(@phones::text[]))
ORDER BY id
LIMIT 1000;

-- Bulk Bring into HyPlug.
-- name: InsertJobadderBringBatch :one
INSERT INTO jobadder_bring_batch (tenant_id, user_id, person_ids)
VALUES (app_current_tenant(), @user_id, @person_ids::text[])
RETURNING id;

-- A batch (only its starter's, when user_id is given).
-- name: GetJobadderBringBatch :one
SELECT * FROM jobadder_bring_batch WHERE id = @id AND (sqlc.narg(user_id)::text IS NULL OR user_id = sqlc.narg(user_id)::text);

-- name: SetJobadderBringBatchRunning :exec
UPDATE jobadder_bring_batch SET status = 'running' WHERE id = @id AND status = 'queued';

-- name: AddJobadderBringResult :exec
UPDATE jobadder_bring_batch SET results = results || jsonb_build_array(@result::jsonb) WHERE id = @id;

-- name: FinishJobadderBringBatch :exec
UPDATE jobadder_bring_batch SET status = @status, error = sqlc.narg(error), finished_at = now() WHERE id = @id;

-- hp jobadder-clear: the archive people never brought into HyPlug (nor
-- deleted for good there, nor named by a placement made live), to remove.
-- Locked, as Bring into HyPlug locks the one it brings in: someone brought
-- in while the clear runs is either brought in first (and left out here,
-- read again once their bring-in commits) or waits for the clear (and is
-- gone).
-- name: JobadderPeopleToClear :many
SELECT id FROM jobadder_person
WHERE candidate_id IS NULL AND erased_at IS NULL AND NOT id = ANY(@in_use::text[])
FOR UPDATE;

-- name: ClearJobadderNotesOnlyAbout :execrows
DELETE FROM jobadder_note n
WHERE n.id IN (SELECT l.note_id FROM jobadder_note_person l WHERE l.person_id = ANY(@person_ids::text[]))
  AND NOT EXISTS (SELECT 1 FROM jobadder_note_person o WHERE o.note_id = n.id AND NOT o.person_id = ANY(@person_ids::text[]));

-- Their files (their notes' went with the notes; files of notes also about
-- someone kept stay).
-- name: ClearJobadderFilesOfPeople :execrows
DELETE FROM jobadder_file WHERE person_id = ANY(@person_ids::text[]);

-- name: ClearJobadderPeople :execrows
DELETE FROM jobadder_person WHERE id = ANY(@person_ids::text[]);

-- Companies, contacts, jobs and placements not made live (held, in
-- HyPlug's Bin, with no company, job or start date), and the applications
-- of those cleared before them (of someone brought in they stay, on their page).
-- name: ClearJobadderRecords :many
WITH gone AS (DELETE FROM jobadder_record r WHERE r.target_id IS NULL
  AND (r.entity <> 'applications' OR NOT EXISTS (SELECT 1 FROM jobadder_person p WHERE p.jobadder_id = r.person_ref))
  RETURNING r.entity)
SELECT entity, count(*)::int AS removed FROM gone GROUP BY entity;

-- name: ClearJobadderInvoices :execrows
DELETE FROM jobadder_invoice WHERE job_order_id IS NULL;

-- Runs nothing kept comes from any more.
-- name: ClearJobadderImports :execrows
DELETE FROM jobadder_import i
WHERE NOT EXISTS (SELECT 1 FROM jobadder_person p WHERE p.import_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM jobadder_note n WHERE n.import_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM jobadder_file f WHERE f.import_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM jobadder_record r WHERE r.import_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM jobadder_invoice v WHERE v.import_id = i.id);
