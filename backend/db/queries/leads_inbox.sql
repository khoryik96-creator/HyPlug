-- The morning lead inbox (1.179.0): the fresh open leads not looked at yet,
-- one per job, with how many candidates fit each (those the caller may not
-- see are not counted: the policy on lead_person hides them).

-- name: InboxLeads :many
SELECT sqlc.embed(l), (f.lead_id IS NOT NULL)::boolean AS favorite,
  (SELECT count(*) FROM lead_person p WHERE p.lead_id = l.id)::int AS people
FROM job_lead l
LEFT JOIN job_lead_favorite f ON f.tenant_id = l.tenant_id AND f.lead_id = l.id AND f.user_id = app_current_user()
WHERE l.status = 'new' AND l.closed_at IS NULL AND l.first_seen_at >= @since
  AND (l.job_key IS NULL OR NOT EXISTS (SELECT 1 FROM job_lead o
    WHERE o.tenant_id = l.tenant_id AND o.job_key = l.job_key AND o.closed_at IS NULL AND o.id < l.id))
ORDER BY l.first_seen_at DESC, l.id DESC
LIMIT @row_limit;

-- name: GetMorningSetting :one
SELECT * FROM lead_morning_setting;

-- name: PutMorningSetting :one
INSERT INTO lead_morning_setting (tenant_id, enabled, region, updated_by)
VALUES (app_current_tenant(), @enabled, @region, app_current_user())
ON CONFLICT (tenant_id) DO UPDATE SET enabled = excluded.enabled, region = excluded.region,
  updated_by = excluded.updated_by, updated_at = now()
RETURNING *;

-- name: GetMorning :one
SELECT * FROM lead_morning WHERE day = @day;

-- A day's morning search, once: no row when it was started already.
-- name: InsertMorning :one
INSERT INTO lead_morning (tenant_id, day, region, titles, created_by)
VALUES (app_current_tenant(), @day, @region, @titles, app_current_user())
ON CONFLICT (tenant_id, day) DO NOTHING
RETURNING *;

-- name: StartMorning :one
UPDATE lead_morning SET status = 'running' WHERE day = @day AND status IN ('queued', 'running')
RETURNING *;

-- name: FinishMorning :execrows
UPDATE lead_morning SET status = @status, search_calls = @search_calls, found = @found, added = @added,
  warnings = @warnings, error = sqlc.narg(error), finished_at = now()
WHERE day = @day AND status IN ('queued', 'running');

-- Morning searches are kept a month.
-- name: DeleteOldMornings :exec
DELETE FROM lead_morning WHERE day < @before;
