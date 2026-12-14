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

-- Follow-ups that run themselves (1.180.0): the open leads being followed up
-- whose follow-up day has come, the oldest first; a closed ad drops off.
-- With followed_by, only the leads that person follows up (1.196.4).
-- name: DueFollowUps :many
SELECT sqlc.embed(l), (f.lead_id IS NOT NULL)::boolean AS favorite,
  (SELECT count(*) FROM lead_person p WHERE p.lead_id = l.id)::int AS people
FROM job_lead l
LEFT JOIN job_lead_favorite f ON f.tenant_id = l.tenant_id AND f.lead_id = l.id AND f.user_id = app_current_user()
WHERE l.status IN ('contacted', 'follow_up') AND l.closed_at IS NULL AND l.follow_up_on IS NOT NULL AND l.follow_up_on <= @day
  AND (sqlc.narg(followed_by)::text IS NULL OR l.followed_by = sqlc.narg(followed_by))
ORDER BY l.follow_up_on, l.id
LIMIT @row_limit;

-- A follow-up sent: the lead is being followed up, and the next is set (or
-- none); who sent it follows it up from now on (1.196.4).
-- name: NudgeLead :one
UPDATE job_lead SET status = 'follow_up', nudges = nudges + 1, nudged_at = now(), follow_up_on = sqlc.narg(next_on), followed_by = app_current_user(),
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;
