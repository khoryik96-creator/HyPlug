-- The jobadder module's records beyond themselves: the files the archive has
-- of companies (1.271.0), contacts, jobs and placements (1.301.0), and what
-- one made live is still to be given.
-- Run inside a tenant-scoped transaction.

-- The archive rows of these JobAdder records (whose files are kept), "jobs/7"
-- each. Not a placement of someone deleted for good in HyPlug: no file of
-- theirs is kept.
-- name: JobadderFileOwners :many
SELECT r.id, r.entity, r.jobadder_id FROM unnest(@owners::text[]) AS w (owner)
JOIN jobadder_record r ON r.entity = split_part(w.owner, '/', 1) AND r.jobadder_id = split_part(w.owner, '/', 2)
WHERE r.entity <> 'placements' OR NOT EXISTS (
  SELECT 1 FROM jobadder_person p WHERE p.jobadder_id = r.person_ref AND p.erased_at IS NOT NULL);

-- The files of some records, the oldest kept first (meta: as JobAdder
-- listed each, its type among it).
-- name: JobadderRecordFiles :many
SELECT id, record_id::text AS record_id, file_name, content_type, size_bytes, meta, storage_key, placed_at, document_id
FROM jobadder_file WHERE record_id = ANY(@record_ids::text[]) ORDER BY id;

-- The companies made live that are still to be given their details, or a
-- file, after this id. chosen_run: only those that run was asked to make
-- live ("": all).
-- name: JobadderCompaniesToDetail :many
SELECT r.id, r.jobadder_id, coalesce(r.edited_record, r.record)::text AS record, r.target_id::text AS company_id, r.details_at
FROM jobadder_record r
WHERE r.entity = 'companies' AND r.target_id IS NOT NULL AND r.id > @after_id::text
  AND (r.details_at IS NULL OR EXISTS (SELECT 1 FROM jobadder_file f WHERE f.record_id = r.id AND f.placed_at IS NULL))
  AND (@chosen_run::text = '' OR EXISTS (SELECT 1 FROM jobadder_transfer_run_record c WHERE c.run_id = @chosen_run::text AND c.record_id = r.id))
ORDER BY r.id LIMIT @row_limit;

-- name: SetJobadderCompanyDetailed :exec
UPDATE jobadder_record SET details_at = now() WHERE id = @id;

-- name: SetJobadderFilePlaced :exec
UPDATE jobadder_file SET placed_at = now(), document_id = sqlc.narg(document_id) WHERE id = @id;

-- The contacts, jobs and placements made live that a file is still to be put
-- on, after this id. chosen_run: as above.
-- name: JobadderRecordsToGiveFiles :many
SELECT r.id, r.entity, r.jobadder_id, r.target_id::text AS target_id
FROM jobadder_record r
WHERE r.entity IN ('contacts', 'jobs', 'placements') AND r.target_id IS NOT NULL AND r.id > @after_id::text
  AND EXISTS (SELECT 1 FROM jobadder_file f WHERE f.record_id = r.id AND f.placed_at IS NULL)
  AND (@chosen_run::text = '' OR EXISTS (SELECT 1 FROM jobadder_transfer_run_record c WHERE c.run_id = @chosen_run::text AND c.record_id = r.id))
ORDER BY r.id LIMIT @row_limit;

-- Someone deleted for good in HyPlug: their JobAdder placements (target_id:
-- in HyPlug), whose files go with them.
-- name: JobadderPlacementsOfPeople :many
SELECT r.id, r.target_id FROM jobadder_person p JOIN jobadder_record r ON r.entity = 'placements' AND r.person_ref = p.jobadder_id
WHERE p.id = ANY(@person_ids::text[]);

-- name: DeleteJobadderFilesOfRecords :many
DELETE FROM jobadder_file WHERE record_id = ANY(@record_ids::text[]) RETURNING storage_key;

-- hp jobadder-clear: the stored files of the records not made live (their
-- rows go with the records).
-- name: JobadderRecordFilesToClear :many
SELECT f.storage_key FROM jobadder_file f JOIN jobadder_record r ON r.id = f.record_id WHERE r.target_id IS NULL;
