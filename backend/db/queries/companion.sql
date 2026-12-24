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
INSERT INTO companion_read (tenant_id, day, read, companion_version, worked, failed, rescued, doubted, last_failed_at, last_unsure_at)
VALUES (app_current_tenant(), current_date, @read, @companion_version, @worked, @failed, @rescued, @doubted,
        CASE WHEN @failed::integer > 0 THEN now() END, CASE WHEN greatest(@rescued::integer, @doubted::integer) > 0 THEN now() END)
ON CONFLICT (tenant_id, day, read, companion_version) DO UPDATE
   SET worked = least(companion_read.worked + excluded.worked, 1000000000),
       failed = least(companion_read.failed + excluded.failed, 1000000000),
       rescued = least(companion_read.rescued + excluded.rescued, 1000000000),
       doubted = least(companion_read.doubted + excluded.doubted, 1000000000),
       last_failed_at = coalesce(excluded.last_failed_at, companion_read.last_failed_at),
       last_unsure_at = coalesce(excluded.last_unsure_at, companion_read.last_unsure_at);

-- name: KeepOutline :exec
-- The outline of the page a read last failed on, on today's row (made by CountReads).
INSERT INTO companion_read (tenant_id, day, read, companion_version, outline)
VALUES (app_current_tenant(), current_date, @read, @companion_version, @outline::jsonb)
ON CONFLICT (tenant_id, day, read, companion_version) DO UPDATE SET outline = excluded.outline;

-- name: ForgetOldReads :exec
DELETE FROM companion_read WHERE day < current_date - 30;

-- name: RecentReads :many
-- The last 7 days by read and companion version (recent: today and yesterday), the most failed first, with
-- the time and page outline of the newest failure, and when its newest page
-- sample was kept.
SELECT g.read, g.companion_version, g.worked, g.failed, g.rescued, g.doubted, g.recent_worked, g.recent_failed, f.last_failed_at, f.outline, s.kept_at AS sample_at
  FROM (SELECT r.read, r.companion_version, sum(r.worked)::integer AS worked, sum(r.failed)::integer AS failed,
               sum(r.rescued)::integer AS rescued, sum(r.doubted)::integer AS doubted,
               coalesce(sum(r.worked) FILTER (WHERE r.day >= current_date - 1), 0)::integer AS recent_worked,
               coalesce(sum(r.failed) FILTER (WHERE r.day >= current_date - 1), 0)::integer AS recent_failed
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
  LEFT JOIN companion_page_sample s ON s.read = g.read AND s.companion_version = g.companion_version
 ORDER BY g.failed DESC, g.read, g.companion_version DESC
 LIMIT 100;

-- name: CompanionReadFailures :many
SELECT f.read::text AS read, f.companion_version::text AS companion_version, f.worked::integer AS worked,
       f.failed::integer AS failed, f.agencies::integer AS agencies
  FROM companion_read_failures(sqlc.arg(since)::interval, sqlc.arg(at_least)::integer) AS f;

-- name: ForgetOldReadsEverywhere :one
SELECT companion_forget_old_reads()::integer AS forgotten;

-- name: KeepSample :exec
-- The private sample of the page a read last failed on (checked by the service first).
INSERT INTO companion_page_sample (tenant_id, read, companion_version, nodes, keys, cut)
VALUES (app_current_tenant(), @read, @companion_version, @nodes::jsonb, @keys::text[], @cut)
ON CONFLICT (tenant_id, read, companion_version) DO UPDATE
   SET nodes = excluded.nodes, keys = excluded.keys, cut = excluded.cut, kept_at = now();

-- name: GetSample :one
SELECT read, companion_version, nodes, keys, cut, kept_at FROM companion_page_sample
 WHERE read = @read AND companion_version = @companion_version AND kept_at >= now() - interval '30 days';

-- name: ForgetOldSamples :exec
DELETE FROM companion_page_sample WHERE kept_at < now() - interval '30 days';

-- name: Overrides :many
-- The agency's applied fixes: each place's selectors or recipes, over the
-- server's file, and the file's value they were made for.
SELECT * FROM companion_page_override ORDER BY key;

-- name: AskFix :one
-- A fix to suggest, unless one is being suggested for the read and version (then no row).
INSERT INTO companion_fix (tenant_id, read, companion_version, origin, evidence, asked_by)
VALUES (app_current_tenant(), @read, @companion_version, @origin, @evidence::jsonb, app_current_user())
ON CONFLICT (tenant_id, read, companion_version) WHERE status = 'suggesting' DO NOTHING
RETURNING *;

-- name: SuggestingFix :one
SELECT * FROM companion_fix WHERE read = @read AND companion_version = @companion_version AND status = 'suggesting';

-- name: LockFix :one
SELECT * FROM companion_fix WHERE id = @id FOR UPDATE;

-- name: FinishFix :execrows
-- The checked fix (or why there is none), once, while it is being suggested.
UPDATE companion_fix SET status = @status, reason = sqlc.narg(reason), changes = @changes::jsonb, model = sqlc.narg(model),
       confidence = sqlc.narg(confidence), note = sqlc.narg(note)
 WHERE id = @id AND status = 'suggesting';

-- name: DecideFix :exec
UPDATE companion_fix SET status = @status, reason = coalesce(sqlc.narg(reason), reason), decided_by = app_current_user(),
       decided_at = sqlc.arg(decided_at)::timestamptz
 WHERE id = @id;

-- name: ApplyOverride :exec
INSERT INTO companion_page_override (tenant_id, key, selectors, recipes, base, fix_id, applied_by)
VALUES (app_current_tenant(), @key, @selectors::text[], sqlc.narg(recipes)::jsonb, @base::jsonb, @fix_id, app_current_user())
ON CONFLICT (tenant_id, key) DO UPDATE
   SET selectors = excluded.selectors, recipes = excluded.recipes, base = excluded.base, fix_id = excluded.fix_id,
       applied_by = excluded.applied_by, applied_at = now();

-- name: RemoveOverrides :execrows
DELETE FROM companion_page_override WHERE fix_id = @fix_id;

-- name: ReplacedFixes :many
-- Applied fixes none of whose places are theirs any more (a later fix changed them all).
SELECT f.id FROM companion_fix f
 WHERE f.status = 'applied' AND NOT EXISTS (SELECT 1 FROM companion_page_override o WHERE o.fix_id = f.id);

-- name: RecentFixes :many
-- The newest fix of each read and companion version in the last 30 days, and every one applied or being tried, newest first.
SELECT f.* FROM companion_fix f
 WHERE f.status IN ('applied', 'trial')
    OR f.id IN (SELECT DISTINCT ON (x.read, x.companion_version) x.id FROM companion_fix x
                 WHERE x.asked_at >= now() - interval '30 days'
                 ORDER BY x.read, x.companion_version, x.asked_at DESC)
 ORDER BY f.asked_at DESC, f.id
 LIMIT 100;
