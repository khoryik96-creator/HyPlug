-- name: OffActions :many
-- Queries owned by the companion module, run inside a tenant-scoped transaction (but CompanionReadFailures and
-- ForgetOldReadsEverywhere: the server's alerts and upkeep, across every company). The actions turned off for the agency.
SELECT action, off_at FROM companion_action_off ORDER BY action;

-- name: TurnOff :execrows
INSERT INTO companion_action_off (tenant_id, action, off_by)
VALUES (app_current_tenant(), @action, app_current_user())
ON CONFLICT (tenant_id, action) DO NOTHING;

-- name: TurnOn :execrows
DELETE FROM companion_action_off WHERE action = @action;

-- name: CountReads :exec
INSERT INTO companion_read (tenant_id, day, read, companion_version, worked, failed, last_failed_at)
VALUES (app_current_tenant(), current_date, @read, @companion_version, @worked, @failed,
        CASE WHEN @failed::integer > 0 THEN now() END)
ON CONFLICT (tenant_id, day, read, companion_version) DO UPDATE
   SET worked = least(companion_read.worked + excluded.worked, 1000000000),
       failed = least(companion_read.failed + excluded.failed, 1000000000),
       last_failed_at = coalesce(excluded.last_failed_at, companion_read.last_failed_at);

-- name: KeepOutline :exec
-- The outline of the page a read last failed on, on today's row (made by CountReads).
INSERT INTO companion_read (tenant_id, day, read, companion_version, outline)
VALUES (app_current_tenant(), current_date, @read, @companion_version, @outline::jsonb)
ON CONFLICT (tenant_id, day, read, companion_version) DO UPDATE SET outline = excluded.outline;

-- name: ForgetOldReads :exec
DELETE FROM companion_read WHERE day < current_date - 30;

-- name: RecentReads :many
-- The last 7 days by read and companion version, the most failed first, with
-- the time and page outline of the newest failure.
SELECT g.read, g.companion_version, g.worked, g.failed, f.last_failed_at, f.outline
  FROM (SELECT r.read, r.companion_version, sum(r.worked)::integer AS worked, sum(r.failed)::integer AS failed
          FROM companion_read r
         WHERE r.day >= current_date - 6
         GROUP BY r.read, r.companion_version) AS g
  LEFT JOIN LATERAL (
        SELECT c.last_failed_at, c.outline
          FROM companion_read c
         WHERE c.read = g.read AND c.companion_version = g.companion_version
           AND c.day >= current_date - 6 AND c.last_failed_at IS NOT NULL
         ORDER BY c.last_failed_at DESC
         LIMIT 1) AS f ON true
 ORDER BY g.failed DESC, g.read, g.companion_version DESC
 LIMIT 100;

-- name: CompanionReadFailures :many
SELECT f.read::text AS read, f.companion_version::text AS companion_version, f.worked::integer AS worked,
       f.failed::integer AS failed, f.agencies::integer AS agencies
  FROM companion_read_failures(sqlc.arg(since)::interval, sqlc.arg(at_least)::integer) AS f;

-- name: ForgetOldReadsEverywhere :one
SELECT companion_forget_old_reads()::integer AS forgotten;
