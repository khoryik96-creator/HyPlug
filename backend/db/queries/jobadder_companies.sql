-- The jobadder module's companies beyond their records (1.271.0): their
-- files in the archive, and what a company made live is still to be given.
-- Run inside a tenant-scoped transaction.

-- The archive rows of these JobAdder companies (whose files are kept).
-- name: JobadderCompanyRecordIDs :many
SELECT id, jobadder_id FROM jobadder_record WHERE entity = 'companies' AND jobadder_id = ANY(@jobadder_ids::text[]);

-- The files of some companies, the oldest kept first (meta: as JobAdder
-- listed each, its type among it).
-- name: JobadderCompanyFiles :many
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

-- hp jobadder-clear: the stored files of the companies not made live (their
-- rows go with the records).
-- name: JobadderCompanyFilesToClear :many
SELECT f.storage_key FROM jobadder_file f JOIN jobadder_record r ON r.id = f.record_id WHERE r.target_id IS NULL;
