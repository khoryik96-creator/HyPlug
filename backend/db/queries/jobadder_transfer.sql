-- The jobadder module's Send to HyPlug: codes MigratorX sends with, the
-- export files it sent, and the runs (import, contacts' sorting, release)
-- on the job queue. Run inside a tenant-scoped transaction, except
-- JobadderTransferCodeByHash (before the company is known).

-- name: JobadderTransferCodeByHash :one
SELECT code_id::text AS code_id, tenant_id::text AS tenant_id, created_by::text AS created_by
FROM app_jobadder_transfer_code(sqlc.arg(code_hash)::text);

-- name: InsertJobadderTransferCode :one
INSERT INTO jobadder_transfer_code (tenant_id, code_hash, prefix, created_by, expires_at)
VALUES (app_current_tenant(), @code_hash, @prefix, @created_by, @expires_at)
RETURNING *;

-- The codes still working, newest first.
-- name: ListJobadderTransferCodes :many
SELECT * FROM jobadder_transfer_code WHERE revoked_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 50;

-- name: RevokeJobadderTransferCode :execrows
UPDATE jobadder_transfer_code SET revoked_at = now() WHERE id = @id AND revoked_at IS NULL;

-- name: JobadderTransferFiles :many
SELECT * FROM jobadder_transfer_file ORDER BY kind, first_ordinal NULLS LAST, created_at;

-- name: JobadderTransferFileForUpdate :one
SELECT * FROM jobadder_transfer_file WHERE kind = @kind AND digest = @digest FOR UPDATE;

-- name: InsertJobadderTransferFile :one
INSERT INTO jobadder_transfer_file (tenant_id, kind, digest, size, first_ordinal, last_ordinal, objects)
VALUES (app_current_tenant(), @kind, @digest, @size, sqlc.narg(first_ordinal), sqlc.narg(last_ordinal), sqlc.narg(objects))
RETURNING *;

-- name: SetJobadderTransferFileReceived :exec
UPDATE jobadder_transfer_file SET received = @received, updated_at = now() WHERE id = @id;

-- name: CompleteJobadderTransferFile :exec
UPDATE jobadder_transfer_file SET received = size, completed_at = now(), exported_at = sqlc.narg(exported_at), updated_at = now()
WHERE id = @id;

-- name: DeleteJobadderTransferFile :exec
DELETE FROM jobadder_transfer_file WHERE id = @id;

-- The whole files of some kind among some digests.
-- name: CompleteJobadderTransferFiles :many
SELECT * FROM jobadder_transfer_file WHERE kind = @kind AND digest = ANY (@digests::text[]) AND completed_at IS NOT NULL;

-- The newest manifest kept whole (by when MigratorX made it).
-- name: NewestJobadderTransferManifest :one
SELECT * FROM jobadder_transfer_file WHERE kind = 'manifest' AND completed_at IS NOT NULL
ORDER BY exported_at DESC NULLS LAST, completed_at DESC LIMIT 1;

-- Files a finished import leaves behind: the parts its manifest no longer
-- lists (the last part of an older export, grown since) and older
-- manifests, whole and there before the run was asked for. A file sent
-- since (a newer export, sent while the import ran) is left alone.
-- name: SupersededJobadderTransferFiles :many
SELECT * FROM jobadder_transfer_file
WHERE completed_at IS NOT NULL AND created_at < @before::timestamptz
  AND ((kind = 'part' AND NOT (digest = ANY (@keep_parts::text[]))) OR (kind = 'manifest' AND digest <> @keep_manifest::text));

-- name: DeleteJobadderTransferFiles :exec
DELETE FROM jobadder_transfer_file;

-- name: InsertJobadderTransferRun :one
INSERT INTO jobadder_transfer_run (tenant_id, action, manifest, buckets, chosen, started_by)
VALUES (app_current_tenant(), @action, sqlc.narg(manifest), @buckets, sqlc.narg(chosen), @started_by)
RETURNING *;

-- The records a release is to make live (none: everything waiting).
-- name: ChooseJobadderTransferRunRecords :exec
INSERT INTO jobadder_transfer_run_record (tenant_id, run_id, record_id)
SELECT app_current_tenant(), @run_id, r.id FROM unnest(@ids::text[]) AS r (id);

-- A run ended: what it was for is on it (chosen, its summary).
-- name: DropJobadderTransferRunRecords :exec
DELETE FROM jobadder_transfer_run_record WHERE run_id = @run_id;

-- name: GetJobadderTransferRun :one
SELECT * FROM jobadder_transfer_run WHERE id = @id;

-- The newest runs first.
-- name: ListJobadderTransferRuns :many
SELECT * FROM jobadder_transfer_run ORDER BY id DESC LIMIT @lim;

-- name: ActiveJobadderTransferRun :one
SELECT EXISTS (SELECT 1 FROM jobadder_transfer_run WHERE status IN ('queued', 'running'))::boolean;

-- name: StartJobadderTransferRun :exec
UPDATE jobadder_transfer_run SET status = 'running', started_at = coalesce(started_at, now()), error = NULL WHERE id = @id;

-- name: SetJobadderTransferRunProgress :exec
UPDATE jobadder_transfer_run SET progress = @progress WHERE id = @id AND status = 'running';

-- name: FinishJobadderTransferRun :exec
UPDATE jobadder_transfer_run SET status = @status, progress = '', summary = @summary, error = sqlc.narg(error), finished_at = now()
WHERE id = @id;

-- Whether an import ever finished for the company (the first one sent is
-- held in the archive until released; later ones hold only while it does).
-- name: JobadderImportFinished :one
SELECT EXISTS (SELECT 1 FROM jobadder_import WHERE finished_at IS NOT NULL)::boolean;
