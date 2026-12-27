-- Queries owned by the pipeline module: the applications JobAdder had. Run
-- inside a tenant-scoped transaction.

-- An application as JobAdder had it, dated as there. No row: the candidate
-- is on the job already.
-- name: InsertImportedApplication :one
INSERT INTO application (tenant_id, job_order_id, candidate_id, stage, step, category, reason, reason_note, channel, created_by,
  created_at, stage_changed_at, as_in_jobadder)
VALUES (app_current_tenant(), @job_order_id, @candidate_id, @stage, sqlc.narg(step), sqlc.narg(category), sqlc.narg(reason), sqlc.narg(reason_note),
  sqlc.narg(channel), app_current_user(), @created_at, @stage_changed_at, true)
ON CONFLICT (tenant_id, job_order_id, candidate_id) DO NOTHING
RETURNING id;

-- Moved on in JobAdder since, and by no one in HyPlug: as it is there now.
-- No row: it is not JobAdder's to move any more, or it stands so already.
-- name: MoveImportedApplication :one
UPDATE application SET stage = @stage, step = sqlc.narg(step), category = sqlc.narg(category), reason = sqlc.narg(reason),
  reason_note = sqlc.narg(reason_note), stage_changed_at = @stage_changed_at, version = version + 1, updated_at = now()
WHERE id = @id AND as_in_jobadder AND stage_changed_at < @stage_changed_at
  AND (stage, step, reason_note) IS DISTINCT FROM (@stage, sqlc.narg(step)::text, sqlc.narg(reason_note)::text)
RETURNING id;

-- A step of an imported application's history, on its day in JobAdder, by no
-- one in HyPlug (what the insert's trigger wrote is cleared first).
-- name: AddStageChange :exec
INSERT INTO application_stage_change (tenant_id, application_id, from_stage, to_stage, from_category, to_category, to_step, changed_at)
VALUES (app_current_tenant(), @application_id, sqlc.narg(from_stage), @to_stage, sqlc.narg(from_category), sqlc.narg(to_category),
  sqlc.narg(to_step), @changed_at);

-- The move just written is JobAdder's: on its day there, by no one here.
-- name: DateLastStageChange :exec
UPDATE application_stage_change SET changed_at = @changed_at, changed_by = NULL
WHERE id = (SELECT c.id FROM application_stage_change c WHERE c.application_id = @application_id ORDER BY c.changed_at DESC, c.id DESC LIMIT 1);

-- Whether anyone is on the job.
-- name: AnyoneOnJob :one
SELECT EXISTS (SELECT 1 FROM application WHERE job_order_id = @job_order_id)::boolean;

-- The template of a name, made when there is none (two made at once are one).
-- name: AddStageTemplateOnce :execrows
INSERT INTO stage_template (tenant_id, name, is_default, steps, created_by)
VALUES (app_current_tenant(), @name, false, @steps, app_current_user())
ON CONFLICT DO NOTHING;

-- name: StageTemplateNamed :one
SELECT * FROM stage_template WHERE lower(name) = lower(@name);

-- A job's stages, unless it has its own.
-- name: AddJobStagePlanOnce :execrows
INSERT INTO job_stage_plan (tenant_id, job_order_id, template_id, steps, customized, updated_by)
VALUES (app_current_tenant(), @job_order_id, sqlc.narg(template_id), @steps, false, app_current_user())
ON CONFLICT DO NOTHING;

-- An imported application, or its candidate's place on its job once a merge
-- dropped it for that one; with the Bin's shown (app.show_binned).
-- name: ImportedApplicationNow :one
SELECT id, binned FROM application
WHERE id = @id OR (job_order_id = @job_order_id AND candidate_id = @candidate_id)
ORDER BY (id = @id) DESC LIMIT 1;
