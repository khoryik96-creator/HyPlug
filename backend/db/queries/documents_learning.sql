-- The CV reader learns from corrections (1.194.0). The company's CVs a
-- person reviewed (any correction or flag), newest first, with their text
-- and the fields corrected, for a training run. Not in the Bin, not a
-- formatted CV or a referee's file. hp runs these on the database owner's
-- connection, where row-level security does not apply: they name the
-- company themselves.
-- name: LearningCVs :many
SELECT d.id, d.candidate_id, d.extracted_text::text AS extracted_text, d.file_name,
       coalesce((SELECT array_agg(DISTINCT r.field ORDER BY r.field) FROM cv_reading_correction r
                 WHERE r.document_id = d.id AND r.field IS NOT NULL), '{}')::text[] AS corrected
FROM document d
WHERE d.tenant_id = app_current_tenant() AND d.extracted_text IS NOT NULL AND d.binned_at IS NULL
  AND d.source NOT IN ('reference', 'formatted')
  AND EXISTS (SELECT 1 FROM cv_reading_correction r WHERE r.document_id = d.id)
ORDER BY d.id DESC
LIMIT @max_rows;

-- hp cv-accuracy: the same CVs with their reading now.
-- name: AccuracyCVs :many
SELECT d.id, d.candidate_id, d.parsed_profile, coalesce(d.parser, '') AS parser
FROM document d
WHERE d.tenant_id = app_current_tenant() AND d.parsed_profile IS NOT NULL AND d.binned_at IS NULL
  AND d.source NOT IN ('reference', 'formatted')
  AND EXISTS (SELECT 1 FROM cv_reading_correction r WHERE r.document_id = d.id)
ORDER BY d.id DESC
LIMIT @max_rows;

-- The companies with corrections (only their ids), and how many of the fields the scorer learns.
-- name: LearningTenants :many
SELECT t.tenant_id::text AS tenant_id, t.corrections::integer AS corrections FROM cv_reading_correction_tenants() AS t;

-- Training runs, the same for the whole server: one at a time is started.
-- name: LockLearning :exec
SELECT pg_advisory_xact_lock(hashtext('cv_reader.run'));

-- A run left unfinished a day (a batch that never came back) is given up.
-- name: GiveUpStaleLearning :exec
UPDATE cv_reader_run SET finished_at = now() WHERE finished_at IS NULL AND started_at < now() - interval '1 day';

-- name: ForgetFinishedLearning :exec
DELETE FROM cv_reader_batch b USING cv_reader_run r WHERE r.id = b.run_id AND r.finished_at IS NOT NULL;

-- A year of training runs is kept (ids and counts only).
-- name: ForgetOldLearningRuns :exec
DELETE FROM cv_reader_run WHERE finished_at < now() - interval '1 year';

-- Whether the weekly training is due: no run started in the last week.
-- name: LearningDue :one
SELECT NOT EXISTS (SELECT 1 FROM cv_reader_run WHERE started_at > now() - interval '7 days') AS due;

-- name: InsertLearningRun :exec
INSERT INTO cv_reader_run (id, started_by, min_corrections) VALUES (@id, @started_by, @min_corrections);

-- name: SetLearningQueued :exec
UPDATE cv_reader_run SET batches = @batches, examples = @examples, corrections = @corrections WHERE id = @id;

-- name: LockLearningRun :one
SELECT id, batches, examples, corrections, min_corrections, fit_queued_at, finished_at, version, started_at
FROM cv_reader_run WHERE id = @id FOR UPDATE;

-- name: LearningRun :one
SELECT id, batches, examples, corrections, min_corrections, fit_queued_at, finished_at, version, started_at,
       (SELECT count(*) FROM cv_reader_batch b WHERE b.run_id = cv_reader_run.id)::integer AS batches_in
FROM cv_reader_run WHERE id = @id;

-- name: SaveLearningBatch :exec
INSERT INTO cv_reader_batch (run_id, batch, features, rows) VALUES (@run_id, @batch, @features, @rows)
ON CONFLICT (run_id, batch) DO UPDATE SET features = EXCLUDED.features, rows = EXCLUDED.rows;

-- name: CountLearningBatches :one
SELECT count(*)::integer AS n FROM cv_reader_batch WHERE run_id = @run_id;

-- name: LearningBatches :many
SELECT batch, features, rows FROM cv_reader_batch WHERE run_id = @run_id ORDER BY batch;

-- name: MarkLearningFitQueued :exec
UPDATE cv_reader_run SET fit_queued_at = now() WHERE id = @id;

-- The next version, under LockLearning.
-- name: SaveLearnedModel :one
INSERT INTO cv_reader_model (version, run_id, features, fields, examples, corrections, min_corrections, active)
SELECT coalesce(max(version), 0) + 1, @run_id, @features, @fields, @examples, @corrections, @min_corrections, @active
FROM cv_reader_model
RETURNING version;

-- name: FinishLearningRun :exec
UPDATE cv_reader_run SET finished_at = now(), version = sqlc.narg(version) WHERE id = @id;

-- name: ForgetLearningBatches :exec
DELETE FROM cv_reader_batch WHERE run_id = @run_id;

-- The newest twenty learned scorers are kept (numbers only).
-- name: ForgetOldModels :exec
DELETE FROM cv_reader_model WHERE version <= (SELECT max(version) - 20 FROM cv_reader_model);

-- The newest learned scorer (readings use it when it is active).
-- name: NewestLearnedModel :one
SELECT version, features, fields, examples, corrections, min_corrections, active, trained_at
FROM cv_reader_model ORDER BY version DESC LIMIT 1;

-- Of the company's CVs' latest readings, the name, email and phone checks the AI did not need.
-- name: AIChecksSaved :one
SELECT coalesce(sum(ai_checks_saved), 0)::integer AS n FROM document_reading WHERE tenant_id = app_current_tenant();
