-- Queries owned by the reports module: activity targets and the forecast's
-- stage weights. Run inside a tenant-scoped transaction.

-- name: ListTargets :many
SELECT * FROM activity_target ORDER BY user_id NULLS FIRST, period;

-- name: DeleteTargets :exec
DELETE FROM activity_target;

-- name: InsertTarget :exec
INSERT INTO activity_target (tenant_id, user_id, period, calls, client_calls, client_meetings, internal_interviews, cvs_sent,
                             interviews, placements, categories, updated_by)
VALUES (app_current_tenant(), sqlc.narg(user_id), @period, sqlc.narg(calls), sqlc.narg(client_calls),
        sqlc.narg(client_meetings), sqlc.narg(internal_interviews), sqlc.narg(cvs_sent), sqlc.narg(interviews), sqlc.narg(placements),
        @categories::jsonb, app_current_user());

-- name: ListStageWeights :many
SELECT * FROM forecast_stage_weight;

-- name: PutStageWeight :exec
INSERT INTO forecast_stage_weight (tenant_id, stage, percent, months_ahead, updated_by)
VALUES (app_current_tenant(), @stage, @percent, @months_ahead, app_current_user())
ON CONFLICT (tenant_id, stage) DO UPDATE SET
  percent = EXCLUDED.percent, months_ahead = EXCLUDED.months_ahead, updated_by = EXCLUDED.updated_by, updated_at = now();

-- Forecasts typed over the worked-out ones (none without placements.fees:read).
-- name: ListTypedForecasts :many
SELECT application_id, stage, stage_changed_at, amount::text AS amount, currency FROM forecast_typed;

-- name: PutTypedForecast :exec
INSERT INTO forecast_typed (tenant_id, application_id, stage, stage_changed_at, amount, currency, typed_by)
VALUES (app_current_tenant(), @application_id, @stage, @stage_changed_at, (@amount::text)::numeric, @currency, app_current_user())
ON CONFLICT (tenant_id, application_id) DO UPDATE SET
  stage = EXCLUDED.stage, stage_changed_at = EXCLUDED.stage_changed_at, amount = EXCLUDED.amount, currency = EXCLUDED.currency,
  typed_by = EXCLUDED.typed_by, typed_at = now();

-- name: DeleteTypedForecast :execrows
DELETE FROM forecast_typed WHERE application_id = @application_id;
