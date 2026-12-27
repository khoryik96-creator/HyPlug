-- Queries owned by the pipeline module. Run inside a tenant-scoped
-- transaction: row-level security limits every query to the current tenant.

-- name: InsertApplication :one
INSERT INTO application (tenant_id, job_order_id, candidate_id, stage, category, channel, created_by)
VALUES (app_current_tenant(), @job_order_id, @candidate_id, @stage, sqlc.narg(category), sqlc.narg(channel), app_current_user())
ON CONFLICT (tenant_id, job_order_id, candidate_id) DO NOTHING
RETURNING *;

-- name: FindApplication :one
SELECT id FROM application WHERE job_order_id = @job_order_id AND candidate_id = @candidate_id;

-- name: GetApplication :one
SELECT * FROM application WHERE id = @id;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- stage_changed_at: now, or when it entered the stage it is put back at (a
-- client's answer taken back). One that stood as JobAdder had it is HyPlug's
-- own from here on.
-- name: MoveApplication :one
UPDATE application SET
  stage = @stage,
  step = sqlc.narg(step),
  category = sqlc.narg(category),
  reason = sqlc.narg(reason),
  reason_note = sqlc.narg(reason_note),
  stage_changed_at = coalesce(sqlc.narg(stage_changed_at)::timestamptz, now()),
  as_in_jobadder = NULL,
  version = version + 1,
  updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- The category of each open application on a job, worked out again when
-- the job's stages change, those the caller may not see too
-- (app_recategorize_job, for pipeline:update). Not a move: no stage history,
-- and their versions stay. How many changed.
-- name: RecategorizeJob :one
SELECT app_recategorize_job(@job_order_id::text, @stages::text[], @steps::text[], @categories::text[])::integer AS changed;

-- A job's pipeline, oldest first (the order cards were added).
-- name: ListJobApplications :many
SELECT * FROM application WHERE job_order_id = @job_order_id ORDER BY id;

-- name: ListCandidateApplications :many
SELECT * FROM application WHERE candidate_id = @candidate_id ORDER BY id DESC;

-- name: PageJobApplications :many
SELECT * FROM application WHERE job_order_id = @job_order_id
  AND (sqlc.narg(stage)::text IS NULL OR stage = sqlc.narg(stage)::text)
  AND (sqlc.narg(cursor)::text IS NULL OR id > sqlc.narg(cursor)::text)
ORDER BY id LIMIT @row_limit;

-- name: PageCandidateApplications :many
SELECT * FROM application WHERE candidate_id = @candidate_id
  AND (sqlc.narg(cursor)::text IS NULL OR id < sqlc.narg(cursor)::text)
ORDER BY id DESC LIMIT @row_limit;

-- The dashboard. Counts per job and stage for the given (open) jobs.
-- name: StageCounts :many
SELECT job_order_id, stage, count(*)::integer AS n
FROM application WHERE job_order_id = ANY(@job_ids::text[])
GROUP BY job_order_id, stage;

-- Longest in one open stage (offer and earlier), past the cutoff. Those that
-- stand as JobAdder had them wait for no one here (nor in the other lists of
-- who waits, below).
-- name: StuckApplications :many
SELECT * FROM application
WHERE job_order_id = ANY(@job_ids::text[])
  AND stage IN ('applied', 'screening', 'submitted', 'interview', 'offer')
  AND stage_changed_at < now() - make_interval(days => @stuck_days::integer) AND as_in_jobadder IS NULL
ORDER BY stage_changed_at LIMIT 10;

-- scoped: only the applications on job_ids (some people's jobs).
-- name: RecentResults :one
SELECT
  count(*) FILTER (WHERE stage = 'placed' AND stage_changed_at > now() - interval '30 days')::integer AS placed_last_30_days,
  count(*) FILTER (WHERE version > 1 AND stage_changed_at > now() - interval '7 days')::integer AS moved_last_7_days
FROM application WHERE NOT @scoped::boolean OR job_order_id = ANY(@job_ids::text[]);

-- Merging candidates: the jobs both are on, with each one's application
-- there (one of the two has to go: a candidate is on a job once).
-- name: OverlappingApplications :many
SELECT a.id AS from_id, k.id AS to_id, a.job_order_id
FROM application a
JOIN application k ON k.job_order_id = a.job_order_id AND k.candidate_id = @to_id
WHERE a.candidate_id = @from_id
ORDER BY a.id;

-- Merging candidates: the applications that carry nothing (see merge.go).
-- name: DeleteApplications :execrows
DELETE FROM application WHERE id = ANY(@ids::text[]);

-- Applications created in a period, with every stage they have been at (in
-- order) and when they were first placed (reports).
-- name: ApplicationFacts :many
SELECT a.id, a.job_order_id, a.candidate_id, a.channel, a.created_at,
  array_agg(c.to_stage ORDER BY c.changed_at, c.id)::text[] AS stages,
  array_agg(coalesce(c.to_category, '') ORDER BY c.changed_at, c.id)::text[] AS categories
FROM application a JOIN application_stage_change c ON c.tenant_id = a.tenant_id AND c.application_id = a.id
WHERE a.created_at >= @from_time AND a.created_at < @to_time
GROUP BY a.id
LIMIT 200000;

-- The "first" queries below read only the moves in the period (by
-- application_stage_change_to_idx) and look back for an earlier one through
-- each application's or job's own moves (application_job_idx,
-- application_stage_change_idx), never the whole history.

-- Applications first placed in a period (reports: time to fill).
-- name: FirstPlacedBetween :many
SELECT a.id, a.job_order_id, a.created_at, min(c.changed_at)::timestamptz AS placed_at
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE c.to_stage = 'placed' AND c.changed_at >= @from_time AND c.changed_at < @to_time
  AND NOT EXISTS (SELECT 1 FROM application_stage_change e
    WHERE e.tenant_id = c.tenant_id AND e.application_id = c.application_id AND e.to_stage = 'placed' AND e.changed_at < @from_time)
GROUP BY a.id
LIMIT 200000;

-- Jobs whose first CV was sent (first move to submitted) between two instants.
-- name: FirstSubmittedBetween :many
SELECT a.job_order_id, min(c.changed_at)::timestamptz AS first_at
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE c.to_stage = 'submitted' AND c.changed_at >= @from_time AND c.changed_at < @to_time
  AND NOT EXISTS (SELECT 1 FROM application o JOIN application_stage_change e ON e.tenant_id = o.tenant_id AND e.application_id = o.id
    WHERE o.tenant_id = a.tenant_id AND o.job_order_id = a.job_order_id AND e.to_stage = 'submitted' AND e.changed_at < @from_time)
GROUP BY a.job_order_id
ORDER BY a.job_order_id
LIMIT 50000;

-- Jobs whose first placement (first move to placed on any of their
-- applications) was between two instants.
-- name: FirstPlacedJobsBetween :many
SELECT a.job_order_id, min(c.changed_at)::timestamptz AS first_at
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE c.to_stage = 'placed' AND c.changed_at >= @from_time AND c.changed_at < @to_time
  AND NOT EXISTS (SELECT 1 FROM application o JOIN application_stage_change e ON e.tenant_id = o.tenant_id AND e.application_id = o.id
    WHERE o.tenant_id = a.tenant_id AND o.job_order_id = a.job_order_id AND e.to_stage = 'placed' AND e.changed_at < @from_time)
GROUP BY a.job_order_id
ORDER BY a.job_order_id
LIMIT 50000;

-- The jobs of some applications (reports: CVs emailed from a candidate on a job).
-- name: JobsOfApplications :many
SELECT id, job_order_id FROM application WHERE id = ANY(@ids::text[]);

-- Of some jobs, those with a move to a stage before an instant (reports: a
-- job's first CV was before the period).
-- name: JobsMovedToBefore :many
SELECT DISTINCT a.job_order_id FROM application a
WHERE a.job_order_id = ANY(@job_ids::text[]) AND EXISTS (SELECT 1 FROM application_stage_change e
  WHERE e.tenant_id = a.tenant_id AND e.application_id = a.id AND e.to_stage = @stage AND e.changed_at < @before);

-- For each of some applications, each stage and category it got to and the
-- last time (reports: conversions ask whether it got there after a moment).
-- name: CategoriesReached :many
SELECT application_id, to_stage, to_category, max(changed_at)::timestamptz AS last_at FROM application_stage_change
WHERE application_id = ANY(@ids::text[])
GROUP BY application_id, to_stage, to_category;

-- Stage moves, newest first (the dashboard's timeline, or one candidate's;
-- one job's, or since a moment: the assistant's Catch me up, 1.189.0).
-- name: StageMoves :many
SELECT c.id, c.application_id, c.from_stage, c.to_stage, c.from_category, c.to_category, c.from_step, c.to_step, c.changed_at, c.changed_by, a.candidate_id, a.job_order_id
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE (sqlc.narg(candidate_id)::text IS NULL OR a.candidate_id = sqlc.narg(candidate_id)::text)
  AND (sqlc.narg(job_id)::text IS NULL OR a.job_order_id = sqlc.narg(job_id)::text)
  AND (sqlc.narg(since)::timestamptz IS NULL OR c.changed_at >= sqlc.narg(since)::timestamptz)
ORDER BY c.changed_at DESC, c.id DESC
LIMIT @max_rows::integer;

-- The applications on some jobs that are or were ever placed (a company's
-- billing: only they can have a placement).
-- name: PlacedApplicationIDsOnJobs :many
SELECT a.id FROM application a
WHERE a.job_order_id = ANY(@job_order_ids::text[])
  AND (a.stage = 'placed' OR EXISTS (
    SELECT 1 FROM application_stage_change c
    WHERE c.tenant_id = a.tenant_id AND c.application_id = a.id AND c.to_stage = 'placed'));

-- The jobs list and the dashboard: per job and stage, when anything last
-- moved there, and how many wait over 7 days in an open stage (offer and earlier).
-- name: JobActivity :many
SELECT job_order_id, stage, max(stage_changed_at)::timestamptz AS last_moved,
  count(*) FILTER (WHERE stage IN ('applied', 'screening', 'submitted', 'interview', 'offer')
                     AND stage_changed_at < now() - interval '7 days' AND as_in_jobadder IS NULL)::integer AS waiting
FROM application WHERE job_order_id = ANY(@job_ids::text[])
GROUP BY job_order_id, stage;

-- The dashboard's week: applications that changed stage this week and the
-- week before, and applications added this week.
-- scoped: only the applications on job_ids (some people's jobs). Unscoped
-- reads only the last two weeks, as before people could be chosen.
-- name: WeekTrends :one
SELECT
  (SELECT count(DISTINCT c.application_id) FROM application_stage_change c
    WHERE c.from_stage IS NOT NULL AND c.changed_at > now() - interval '7 days'
      AND (NOT @scoped::boolean OR c.application_id IN (SELECT id FROM application WHERE job_order_id = ANY(@job_ids::text[]))))::integer AS moved_this_week,
  (SELECT count(DISTINCT c.application_id) FROM application_stage_change c
    WHERE c.from_stage IS NOT NULL AND c.changed_at > now() - interval '14 days' AND c.changed_at <= now() - interval '7 days'
      AND (NOT @scoped::boolean OR c.application_id IN (SELECT id FROM application WHERE job_order_id = ANY(@job_ids::text[]))))::integer AS moved_last_week,
  (SELECT count(*) FROM application WHERE created_at > now() - interval '7 days'
      AND (NOT @scoped::boolean OR job_order_id = ANY(@job_ids::text[])))::integer AS added_this_week;

-- The Bin: applications of binned candidates or jobs are hidden with them.
-- name: ApplicationsOf :many
SELECT id, candidate_id, job_order_id FROM application
WHERE candidate_id = ANY(@candidate_ids::text[]) OR job_order_id = ANY(@job_ids::text[]);

-- name: SetApplicationsBinned :exec
UPDATE application SET binned = @binned WHERE id = ANY(@ids::text[]);

-- name: PurgeApplications :exec
DELETE FROM application WHERE id = ANY(@ids::text[]) AND binned;

-- Stage templates: the default first, then by name.
-- name: ListStageTemplates :many
SELECT t.*, (SELECT count(*) FROM job_stage_plan p WHERE p.template_id = t.id)::integer AS job_count
FROM stage_template t ORDER BY t.is_default DESC, lower(t.name), t.id;

-- name: GetStageTemplate :one
SELECT * FROM stage_template WHERE id = @id;

-- name: DefaultStageTemplate :one
SELECT * FROM stage_template WHERE is_default;

-- Only one default: the others stop being it.
-- name: ClearDefaultStageTemplate :exec
UPDATE stage_template SET is_default = false, updated_at = now() WHERE is_default AND id <> @keep_id;

-- name: InsertStageTemplate :one
INSERT INTO stage_template (tenant_id, name, is_default, steps, created_by)
VALUES (app_current_tenant(), @name, @is_default, @steps, app_current_user())
RETURNING *;

-- name: UpdateStageTemplate :one
UPDATE stage_template SET name = @name, is_default = @is_default, steps = @steps, version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- name: DeleteStageTemplate :execrows
DELETE FROM stage_template WHERE id = @id;

-- Jobs that chose a deleted template keep their stages, as their own.
-- name: ForgetStageTemplate :exec
UPDATE job_stage_plan SET template_id = NULL, customized = true WHERE template_id = @template_id;

-- name: GetJobStagePlan :one
SELECT * FROM job_stage_plan WHERE job_order_id = @job_order_id;

-- The stage plans of several jobs at once (those without one are left out).
-- name: JobStagePlans :many
SELECT job_order_id, steps FROM job_stage_plan WHERE job_order_id = ANY(@job_ids::text[]);

-- name: UpsertJobStagePlan :one
INSERT INTO job_stage_plan (tenant_id, job_order_id, template_id, steps, customized, updated_by)
VALUES (app_current_tenant(), @job_order_id, sqlc.narg(template_id), @steps, @customized, app_current_user())
ON CONFLICT (tenant_id, job_order_id) DO UPDATE
SET template_id = EXCLUDED.template_id, steps = EXCLUDED.steps, customized = EXCLUDED.customized,
    updated_by = EXCLUDED.updated_by, updated_at = now(), version = job_stage_plan.version + 1
WHERE job_stage_plan.version = @expected_version
RETURNING *;

-- name: DeleteJobStagePlan :execrows
DELETE FROM job_stage_plan WHERE job_order_id = @job_order_id AND version = @expected_version;

-- name: PipelineColumnCounts :many
SELECT stage, step, count(*)::int AS n,
  count(*) FILTER (WHERE stage <> 'placed' AND stage_changed_at <= now() - interval '7 days' AND as_in_jobadder IS NULL)::int AS waiting
FROM application WHERE job_order_id = @job_order_id
GROUP BY stage, step;

-- People who applied (a careers page, a job board, a referral: not added by
-- a recruiter) to these jobs since a time, newest first (notifications). Not
-- those who applied in JobAdder.
-- name: ApplicantsSince :many
SELECT id, created_at FROM application
WHERE job_order_id = ANY(@job_ids::text[]) AND channel IS NOT NULL AND created_at > @since AND as_in_jobadder IS NULL
ORDER BY created_at DESC, id DESC
LIMIT 50;

-- Moves to a stage in a period by a person (by some people: user_ids, or
-- anyone when empty), with the candidate (reports: CVs sent are moves to
-- submitted).
-- name: MovesToStageBetween :many
SELECT c.changed_by::text AS changed_by, c.changed_at, a.candidate_id, c.application_id, a.job_order_id AS job_id
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE c.to_stage = @stage AND c.from_stage IS DISTINCT FROM c.to_stage AND c.changed_at >= @from_time AND c.changed_at < @to_time AND c.changed_by IS NOT NULL
  AND (coalesce(cardinality(@user_ids::text[]), 0) = 0 OR c.changed_by = ANY(@user_ids::text[]))
ORDER BY c.changed_at, c.id
LIMIT 200000;

-- Stage moves by people in a period (by some people: user_ids, or anyone
-- when empty), with the candidate (reports: targets per category). The caller works out each side's category: a move recorded
-- without one (before categories) is in its stage's first.
-- name: MovesToCategoryBetween :many
SELECT c.changed_by::text AS changed_by, c.changed_at, c.application_id, a.candidate_id, a.job_order_id AS job_id,
  c.from_stage, c.from_category, c.to_stage, c.to_category
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE c.changed_at >= @from_time AND c.changed_at < @to_time AND c.changed_by IS NOT NULL
  AND (coalesce(cardinality(@user_ids::text[]), 0) = 0 OR c.changed_by = ANY(@user_ids::text[]))
ORDER BY c.changed_at, c.id
LIMIT 200000;

-- Applications now at some stages (reports: the revenue forecast). Of those
-- that stand as JobAdder had them, only the ones going on now: on open_jobs,
-- and not placed yet (its fee was invoiced there).
-- name: ApplicationsAtStages :many
SELECT * FROM application
WHERE stage = ANY(@stages::text[])
  AND (as_in_jobadder IS NULL OR (stage <> 'placed' AND job_order_id = ANY(@open_jobs::text[])))
ORDER BY id LIMIT 5000;

-- Stage categories (empty: the standard ones), in order.
-- name: ListStageCategories :many
SELECT * FROM stage_category ORDER BY position, key;

-- Saving the categories replaces the list; the lock keeps two saves apart.
-- name: LockStageCategories :exec
SELECT pg_advisory_xact_lock(hashtext('stage_category:' || app_current_tenant()));

-- name: DeleteStageCategories :exec
DELETE FROM stage_category WHERE true;

-- name: InsertStageCategory :exec
INSERT INTO stage_category (tenant_id, key, label, kind, position, updated_by)
VALUES (app_current_tenant(), @key, @label, @kind, @position, app_current_user());

-- How much still uses some categories: stages of templates and jobs, and
-- open applications. A stage or application with no category (from before
-- categories) is in its kind's standard one, keyed by the kind.
-- name: StageCategoryUse :one
SELECT
  ((SELECT count(*) FROM stage_template t, jsonb_array_elements(t.steps) s
    WHERE coalesce(nullif(s->>'category', ''), s->>'stage') = ANY(@keys::text[]))
   + (SELECT count(*) FROM job_stage_plan p, jsonb_array_elements(p.steps) s
    WHERE coalesce(nullif(s->>'category', ''), s->>'stage') = ANY(@keys::text[])))::integer AS stages,
  (SELECT count(*) FROM application WHERE coalesce(category, stage) = ANY(@keys::text[]) AND stage NOT IN ('rejected', 'withdrawn'))::integer AS applications;

-- The application, held until the transaction ends: an interview, an offer
-- or a placement added meanwhile waits (its key on the application), so a
-- removal checks for them with nothing on its way.
-- name: LockApplication :one
SELECT * FROM application WHERE id = @id FOR UPDATE;

-- Who a client turned down: these candidates' rejections with reason
-- client_rejected on these jobs (a client's jobs), newest first.
-- name: ClientRejections :many
SELECT candidate_id, job_order_id, stage_changed_at, reason_note FROM application
WHERE candidate_id = ANY(@candidate_ids::text[]) AND job_order_id = ANY(@job_ids::text[])
  AND stage = 'rejected' AND reason = 'client_rejected'
ORDER BY stage_changed_at DESC;

-- The candidate and job of some applications (reports: what an activity was about).
-- name: ApplicationLinks :many
SELECT id, candidate_id, job_order_id AS job_id FROM application WHERE id = ANY(@ids::text[]);

-- The Today list (1.191.0): who applied themselves to some jobs since then
-- and is still at applied, newest first.
-- name: TodayApplicants :many
SELECT * FROM application
WHERE job_order_id = ANY(@job_ids::text[]) AND channel IS NOT NULL AND stage = 'applied' AND created_at > @since AND as_in_jobadder IS NULL
ORDER BY created_at DESC, id DESC
LIMIT 50;

-- The Today list: the applications on some jobs at a stage since before
-- then (e.g. at submitted for 7 days), longest first.
-- name: TodayAtStage :many
SELECT * FROM application
WHERE job_order_id = ANY(@job_ids::text[]) AND stage = @stage AND stage_changed_at < @before AND as_in_jobadder IS NULL
ORDER BY stage_changed_at, id
LIMIT 200;

-- A candidate merge that can be undone for 30 days (1.192.0): the
-- applications it moved, by id, and only those back; an application dropped
-- on a job both were on is kept whole (with its stage history) and put back
-- as it was (the history its insert adds is replaced by the one kept).
-- name: MoveApplicationsToCandidateNoted :many
UPDATE application SET candidate_id = @to_id, updated_at = now() WHERE candidate_id = @from_id RETURNING id;

-- name: MoveApplicationsBack :many
UPDATE application SET candidate_id = @to_id, updated_at = now() WHERE candidate_id = @from_id AND id = ANY(@ids::text[]) RETURNING id;

-- name: ApplicationsSnapshot :one
SELECT coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM application a WHERE a.id = ANY(@ids::text[])), '[]'::jsonb)::jsonb AS apps,
       coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM application_stage_change c WHERE c.application_id = ANY(@ids::text[])), '[]'::jsonb)::jsonb AS changes;

-- (jsonb_populate_record(...)).*, not SELECT * FROM jsonb_populate_recordset:
-- sqlc rewrites that star into one column, the whole row.
-- name: RestoreApplications :execrows
INSERT INTO application SELECT (jsonb_populate_record(NULL::application, x)).* FROM jsonb_array_elements(@apps::jsonb) AS x;

-- name: ClearStageChanges :exec
DELETE FROM application_stage_change WHERE application_id = ANY(@ids::text[]);

-- name: RestoreStageChanges :exec
INSERT INTO application_stage_change SELECT (jsonb_populate_record(NULL::application_stage_change, x)).* FROM jsonb_array_elements(@changes::jsonb) AS x;

-- A candidate merge moves the duplicate's places on jobs in the Bin too
-- (hidden with their job), or they would stay with the duplicate: what
-- app.show_binned is, to set it for the move and back after.
-- name: ShowBinnedSetting :one
SELECT coalesce(current_setting('app.show_binned', true), '')::text AS value;

-- name: SetShowBinned :exec
SELECT set_config('app.show_binned', @value::text, true);

-- How far each job's candidates got, ever (Bola's client history, 1.216.0):
-- per job, the candidates added and how many reached CV sent, interview,
-- offer and placed (one added straight at a later stage passed the earlier
-- ones, as reports count it), and its first placement (the first move to
-- placed, as reports' time to fill). Through each job's
-- own applications (application_job_idx) and their moves.
-- name: JobReach :many
WITH furthest AS (
  SELECT a.job_order_id,
    max(array_position(ARRAY['applied', 'screening', 'submitted', 'interview', 'offer', 'placed']::text[], c.to_stage)) AS furthest,
    min(c.changed_at) FILTER (WHERE c.to_stage = 'placed') AS placed_at
  FROM application a JOIN application_stage_change c ON c.tenant_id = a.tenant_id AND c.application_id = a.id
  WHERE a.job_order_id = ANY(@job_ids::text[])
  GROUP BY a.id
)
SELECT job_order_id,
  count(*)::int AS added,
  (count(*) FILTER (WHERE furthest >= 3))::int AS submitted,
  (count(*) FILTER (WHERE furthest >= 4))::int AS interviewed,
  (count(*) FILTER (WHERE furthest >= 5))::int AS offered,
  (count(*) FILTER (WHERE furthest >= 6))::int AS placed,
  coalesce(min(placed_at), now())::timestamptz AS first_placed_at -- now when never placed: read only with placed > 0
FROM furthest
GROUP BY job_order_id;

-- Each job's placements and its first (Bola's client history, every
-- client's line): only the moves to placed (application_stage_change_to_idx),
-- never the whole history, so it stays quick on a large agency.
-- name: JobPlacements :many
SELECT a.job_order_id, count(DISTINCT a.id)::int AS placed, min(c.changed_at)::timestamptz AS first_placed_at
FROM application_stage_change c JOIN application a ON a.tenant_id = c.tenant_id AND a.id = c.application_id
WHERE c.to_stage = 'placed' AND a.job_order_id = ANY(@job_ids::text[])
GROUP BY a.job_order_id;

-- When each of these candidates was last put on a job or moved on one, any job (who is worth a call again, 1.278.0).
-- name: LastMovedCandidates :many
SELECT candidate_id, max(stage_changed_at)::timestamptz AS at FROM application
WHERE candidate_id = ANY(@candidate_ids::text[]) GROUP BY candidate_id;
