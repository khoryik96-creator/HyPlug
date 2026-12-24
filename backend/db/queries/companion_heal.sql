-- name: LockHealing :exec
-- Healing (1.264.0), run inside a tenant-scoped transaction (but HealDueTenants and HealOutcomes: the server's upkeep
-- and alerts, across every company). One at a time per agency: reports, answers, decisions and the hourly round.
SELECT pg_advisory_xact_lock(hashtextextended('companion_heal:' || app_current_tenant(), 0));

-- name: PoolSample :exec
-- A checked page sample.
INSERT INTO companion_heal_sample (tenant_id, read, companion_version, kind, nodes, keys, found, cut, reported_by, page_hash)
VALUES (app_current_tenant(), @read, @companion_version, @kind, @nodes::jsonb, @keys::text[], @found::jsonb, @cut, app_current_user(), @page_hash);

-- name: PoolSampleAgain :execrows
-- The same page of a read is kept once: seen again, it counts from now, with how it was read this time.
UPDATE companion_heal_sample
   SET companion_version = @companion_version, kind = @kind, keys = @keys::text[], found = @found::jsonb, cut = @cut, kept_at = now()
 WHERE read = @read AND page_hash = @page_hash;

-- name: TrimPool :exec
-- The newest of a read: 5 it failed on (per companion version), 3 it was rescued on, 3 it worked on.
DELETE FROM companion_heal_sample WHERE id IN (
  SELECT x.id FROM (
    SELECT s.id, s.kind, row_number() OVER (PARTITION BY s.kind, CASE WHEN s.kind = 'failed' THEN s.companion_version ELSE '' END
                                            ORDER BY s.kept_at DESC, s.id DESC) AS place
      FROM companion_heal_sample s WHERE s.read = @read) AS x
   WHERE x.place > CASE WHEN x.kind = 'failed' THEN 5 ELSE 3 END);

-- name: ForgetOldPool :exec
DELETE FROM companion_heal_sample WHERE kept_at < now() - interval '14 days';

-- name: ForgetReadWith :exec
-- Pages read since a fix now taken back was applied: what its places found there may be wrong, and the next fix would be
-- checked on it.
DELETE FROM companion_heal_sample
 WHERE kind <> 'failed' AND kept_at >= sqlc.arg(since)::timestamptz AND found ?| @places::text[];

-- name: PoolSamples :many
SELECT id, companion_version, kind, nodes, keys, found, cut, reported_by, kept_at FROM companion_heal_sample
 WHERE read = @read AND kept_at >= now() - interval '14 days'
 ORDER BY kept_at DESC, id DESC;

-- name: FailingReads :many
-- Today's and yesterday's reads by companion version that failed 3 times or more and at least one time in 5, or mostly
-- failed, were rescued or doubted (domain_heal.go, FailingRead), with how many different pages kept in the last day show
-- it (of companions as new or newer: an older one may fail for a reason of its own): since the read's fix now applied,
-- when there is one (a page from before it shows the change that fix is for). A read's newest companion comes first.
SELECT r.read, r.companion_version, sum(r.worked)::integer AS worked, sum(r.failed)::integer AS failed,
       (sum(r.rescued) + sum(r.doubted))::integer AS unsure, greatest(max(r.last_failed_at), max(r.last_unsure_at))::timestamptz AS last_at,
       (SELECT count(*) FROM companion_heal_sample s
         WHERE s.read = r.read AND s.kind IN ('failed', 'rescued') AND s.kept_at >= now() - interval '24 hours'
           AND string_to_array(s.companion_version, '.')::integer[] >= string_to_array(r.companion_version, '.')::integer[]
           AND NOT EXISTS (SELECT 1 FROM companion_fix f WHERE f.read = s.read AND f.status = 'applied' AND f.decided_at > s.kept_at))::integer AS pages
  FROM companion_read r
 WHERE r.day >= current_date - 1
 GROUP BY r.read, r.companion_version
HAVING companion_read_goes_wrong(sum(r.worked), sum(r.failed), sum(r.rescued) + sum(r.doubted)) AND greatest(max(r.last_failed_at), max(r.last_unsure_at)) IS NOT NULL
 ORDER BY max(sum(r.failed)) OVER (PARTITION BY r.read) DESC, r.read, string_to_array(r.companion_version, '.')::integer[] DESC;

-- name: NewestCompanion :one
-- The newest companion that told HyPlug its reads today or yesterday.
SELECT companion_version FROM companion_read WHERE day >= current_date - 1
 ORDER BY string_to_array(companion_version, '.')::integer[] DESC LIMIT 1;

-- name: ReadRates :many
-- How each read went in the last 7 days.
SELECT read, sum(worked)::integer AS worked, sum(failed)::integer AS failed FROM companion_read
 WHERE day >= current_date - 6 GROUP BY read ORDER BY read;

-- name: WantedBaselines :many
-- The reads used and working lately with fewer than 3 samples of a working page kept.
SELECT r.read FROM companion_read r
 WHERE r.day >= current_date - 6
 GROUP BY r.read
HAVING sum(r.worked) > 0 AND (SELECT count(*) FROM companion_heal_sample s WHERE s.read = r.read AND s.kind = 'worked') < 3
 ORDER BY r.read;

-- name: TrialCapable :one
-- Whether a companion that can try fixes (1.26.0 or later) told HyPlug its reads today or yesterday.
SELECT EXISTS (SELECT 1 FROM companion_read
                WHERE day >= current_date - 1 AND string_to_array(companion_version, '.')::integer[] >= ARRAY[1, 26, 0]) AS capable;

-- name: GetHealSetting :one
SELECT mode, version FROM companion_heal_setting;

-- name: SetHealSetting :one
-- The agency's choice, over the version read (0: never chosen yet); no row when someone changed it meanwhile.
INSERT INTO companion_heal_setting (tenant_id, mode, updated_by)
SELECT app_current_tenant(), @mode, app_current_user()
 WHERE @version::integer = 0 OR EXISTS (SELECT 1 FROM companion_heal_setting)
ON CONFLICT (tenant_id) DO UPDATE
   SET mode = excluded.mode, version = companion_heal_setting.version + 1, updated_by = excluded.updated_by, updated_at = now()
 WHERE companion_heal_setting.version = @version::integer
RETURNING mode, version;

-- name: HealFixes :many
-- What the rules look at: every fix being made, ready or tried, and those of the last 8 days.
SELECT id, read, companion_version, origin, status, asked_at, decided_at, decided_by, reason, jsonb_array_length(changes)::integer AS places FROM companion_fix
 WHERE status IN ('suggesting', 'ready', 'trial') AND asked_at >= now() - interval '30 days'
    OR asked_at >= now() - interval '8 days' OR decided_at >= now() - interval '8 days'
 ORDER BY asked_at DESC, id;

-- name: TrialFix :one
SELECT * FROM companion_fix WHERE status = 'trial';

-- name: StartTrial :execrows
UPDATE companion_fix SET status = 'trial', note = NULL, outcome = '{}', evidence = @evidence::jsonb,
       trial_started_at = sqlc.arg(started_at)::timestamptz, trial_ends_at = sqlc.arg(ends_at)::timestamptz
 WHERE id = @id AND status = 'ready';

-- name: ReadyAgain :exec
-- A trial over without a verdict: it waits for an owner or admin, saying why.
UPDATE companion_fix SET status = 'ready', note = @note, decided_at = sqlc.arg(at)::timestamptz WHERE id = @id AND status = 'trial';

-- name: WaitingFixes :many
-- HyPlug's own fixes that wait for one of these reasons only: tried once it is over.
SELECT * FROM companion_fix
 WHERE status = 'ready' AND origin = 'auto' AND note = ANY(@notes::text[]) AND asked_at >= now() - interval '3 days'
 ORDER BY asked_at, id LIMIT 5;

-- name: UsedFixes :many
-- Those of the fixes a companion used that are applied or being tried.
SELECT id, status, outcome FROM companion_fix WHERE id = ANY(@ids::text[]) AND status IN ('applied', 'trial') ORDER BY id FOR UPDATE;

-- name: SetOutcome :exec
UPDATE companion_fix SET outcome = @outcome::jsonb WHERE id = @id;

-- name: AppliedFixes :many
SELECT * FROM companion_fix WHERE status = 'applied' ORDER BY id;

-- name: RefusedChanges :many
-- What the fixes of a read changed that an owner or admin dismissed, stopped or undid in the last 30 days (not one
-- a newer fix they applied replaced).
SELECT changes FROM companion_fix
 WHERE read = @read AND status IN ('dismissed', 'rolled_back', 'undone') AND decided_by <> sqlc.arg(system)::text
   AND reason IS DISTINCT FROM sqlc.arg(replaced)::text AND decided_at >= now() - interval '30 days'
 ORDER BY decided_at DESC, id LIMIT 20;

-- name: StampBase :exec
UPDATE companion_page_override SET base = @base::jsonb WHERE key = @key AND base IS NULL;

-- name: RemoveOverride :exec
DELETE FROM companion_page_override WHERE key = @key;

-- name: FixEvents :many
-- What became of the fixes HyPlug asked for by itself, for the bell: kept, stopped (tried, or applied and undone by
-- HyPlug for one of these reasons, whoever asked for it), waiting, or one for a developer (not one that only needs the
-- companion updated).
SELECT id, read, status, note, reason, coalesce(decided_at, asked_at)::timestamptz AS at FROM companion_fix
 WHERE coalesce(decided_at, asked_at) >= sqlc.arg(since)::timestamptz
   AND ((origin = 'auto' AND (status = 'ready' OR (status = 'no_fix' AND reason IS DISTINCT FROM sqlc.arg(companion)::text)
                              OR (status = 'applied' AND decided_by = 'system')))
        OR (status = 'rolled_back' AND decided_by = 'system')
        OR (status = 'undone' AND decided_by = 'system' AND reason = ANY(sqlc.arg(stopped)::text[])))
 ORDER BY coalesce(decided_at, asked_at) DESC, id
 LIMIT 20;

-- name: HealDueTenants :many
SELECT d.tenant_id::text AS tenant_id FROM companion_heal_due() AS d ORDER BY d.tenant_id;

-- name: HealOutcomes :many
SELECT o.read::text AS read, o.outcome::text AS outcome, o.agencies::integer AS agencies
  FROM companion_heal_outcomes(sqlc.arg(since)::interval, sqlc.arg(stopped)::text, sqlc.arg(companion)::text) AS o;
