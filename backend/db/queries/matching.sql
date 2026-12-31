-- Queries owned by the matching module. Run inside a tenant-scoped transaction.
-- Lists never return sent_job / sent_cv: they are only for checking the AI's quotes.

-- name: InsertMatch :one
INSERT INTO job_match (tenant_id, application_id, job_id, sent_job, sent_cv, job_hash, cv_hash, created_by)
VALUES (app_current_tenant(), @application_id, @job_id, @sent_job, @sent_cv, @job_hash, sqlc.narg(cv_hash), app_current_user())
RETURNING id, application_id, job_id, status, score, summary, reasons, dropped, error, model, created_at, scored_at, job_hash,
  dimensions, strengths, gaps;

-- The latest score of each of a job's applications.
-- name: LatestForJob :many
SELECT DISTINCT ON (application_id)
  id, application_id, job_id, status, score, summary, reasons, dropped, error, model, created_at, scored_at, job_hash,
  dimensions, strengths, gaps
FROM job_match
WHERE job_id = @job_id
ORDER BY application_id, created_at DESC, id DESC
LIMIT 1000;

-- name: LatestForApplication :many
SELECT id, application_id, job_id, status, score, summary, reasons, dropped, error, model, created_at, scored_at, job_hash,
  dimensions, strengths, gaps
FROM job_match
WHERE application_id = @application_id
ORDER BY created_at DESC, id DESC
LIMIT 1;

-- An application's latest score: its status and the fingerprints of the job
-- text and CV text it was made from (the same CV read again is not scored again).
-- name: LatestFingerprints :many
SELECT status, job_hash, cv_hash FROM job_match
WHERE application_id = @application_id
ORDER BY created_at DESC, id DESC
LIMIT 1;

-- A match waiting for the AI, with what it was sent, locked while its answer is saved.
-- name: GetQueuedForUpdate :one
SELECT id, sent_job, sent_cv, created_by FROM job_match
WHERE id = @id AND status = 'queued'
FOR UPDATE;

-- name: SaveScore :execrows
UPDATE job_match
SET status = @status, score = sqlc.narg(score), summary = sqlc.narg(summary), reasons = @reasons, dropped = @dropped,
    dimensions = @dimensions, strengths = @strengths, gaps = @gaps,
    error = sqlc.narg(error), model = sqlc.narg(model), input_tokens = @input_tokens, output_tokens = @output_tokens,
    scored_at = now(), sent_job = NULL, sent_cv = NULL
WHERE id = @id AND status = 'queued';

-- AI candidate searches (CV Studio's AI Crawler). A user sees only their own.
-- name: InsertTalentSearch :one
INSERT INTO talent_search (tenant_id, created_by, status, jd, boolean, filters, strict, considered, sent, summary, finished_at, job_id, job_hash, brief_hash, first_id)
VALUES (app_current_tenant(), app_current_user(), @status, sqlc.narg(jd), sqlc.narg(boolean), @filters, @strict, @considered, @sent,
        sqlc.narg(summary), CASE WHEN @status::text = 'queued' THEN NULL ELSE now() END, sqlc.narg(job_id), sqlc.narg(job_hash), sqlc.narg(brief_hash), sqlc.narg(first_id))
RETURNING *;

-- A search (not one of its next rounds).
-- name: GetTalentSearch :one
SELECT * FROM talent_search WHERE id = @id AND created_by = app_current_user() AND job_id IS NULL AND first_id IS NULL;

-- name: ListTalentSearches :many
SELECT * FROM talent_search WHERE created_by = app_current_user() AND job_id IS NULL AND first_id IS NULL
 ORDER BY created_at DESC, id DESC LIMIT 10;

-- Held while a next round is chosen, so two at once do not send the same candidates.
-- name: LockTalentSearch :one
SELECT * FROM talent_search WHERE id = @id AND created_by = app_current_user() AND job_id IS NULL AND first_id IS NULL
   FOR UPDATE;

-- A search's next rounds, oldest first.
-- name: TalentSearchRounds :many
SELECT * FROM talent_search WHERE first_id = @first_id ORDER BY created_at, id;

-- A job's AI scope check: every batch, whoever asked (newest last).
-- name: JobScopeBatches :many
SELECT id, status, sent, results, error, created_at, finished_at, brief_hash FROM talent_search
 WHERE job_id = @job_id ORDER BY created_at, id;

-- What the AI listed this version of a job asks for (none: not yet): the
-- first answer that brought it, for good.
-- name: JobKeyRequirements :many
SELECT key_requirements FROM talent_search
 WHERE job_id = @job_id AND job_hash = @job_hash AND cardinality(key_requirements) > 0
 ORDER BY finished_at, id LIMIT 1;

-- Those marked not for a job, newest first.
-- name: JobDismissals :many
SELECT candidate_id, reason, dismissed_by, created_at FROM job_dismissal WHERE job_id = @job_id ORDER BY created_at DESC;

-- name: DismissForJob :exec
INSERT INTO job_dismissal (tenant_id, job_id, candidate_id, reason, dismissed_by)
VALUES (app_current_tenant(), @job_id, @candidate_id, sqlc.narg(reason), app_current_user())
ON CONFLICT (tenant_id, job_id, candidate_id) DO UPDATE SET reason = EXCLUDED.reason, dismissed_by = EXCLUDED.dismissed_by, created_at = now();

-- name: UndismissForJob :execrows
DELETE FROM job_dismissal WHERE job_id = @job_id AND candidate_id = @candidate_id;

-- The AI's answer (in the Go worker: no user, so by id).
-- name: TalentSearchForAnswer :one
SELECT * FROM talent_search WHERE id = @id;

-- name: FinishTalentSearch :execrows
UPDATE talent_search
   SET status = @status, results = @results, summary = sqlc.narg(summary), must_haves = @must_haves,
       nice_to_haves = @nice_to_haves, key_requirements = @key_requirements,
       suggested_boolean = sqlc.narg(suggested_boolean), error = sqlc.narg(error),
       model = sqlc.narg(model), tokens = @tokens, finished_at = now()
 WHERE id = @id AND status = 'queued';

-- Applications taken off their job: their fit scores go with them.
-- name: DeleteApplicationMatches :exec
DELETE FROM job_match WHERE application_id = ANY(@ids::text[]);

-- A search written by the AI from what a recruiter said (1.70.0): the person's own.
-- name: InsertSearchWriting :one
INSERT INTO talent_search_writing (tenant_id, created_by, options, salary_cap)
VALUES (app_current_tenant(), app_current_user(), @options, sqlc.narg(salary_cap))
RETURNING *;

-- name: GetSearchWriting :one
SELECT * FROM talent_search_writing WHERE id = @id AND created_by = app_current_user();

-- Written searches are kept a day: what was asked is in the search people go on with.
-- name: DeleteOldSearchWritings :exec
DELETE FROM talent_search_writing WHERE created_at < now() - interval '1 day';

-- The AI's answer (in the Go worker: no user, so by id).
-- name: SearchWritingForAnswer :one
SELECT * FROM talent_search_writing WHERE id = @id;

-- name: FinishSearchWriting :execrows
UPDATE talent_search_writing
   SET status = @status, search = sqlc.narg(search), error = sqlc.narg(error), model = sqlc.narg(model), tokens = @tokens, finished_at = now()
 WHERE id = @id AND status = 'writing';

-- Bola's alerts (1.218.0): when each job's possible candidates were last
-- checked for new ones, and who was found once each.
-- name: WatchCheckedAt :many
SELECT job_id, checked_at, baselined_at FROM match_watch WHERE job_id = ANY(@job_ids::text[]);

-- A check done (baselined: it was a full one; the first full check's time is kept).
-- name: MarkWatched :exec
INSERT INTO match_watch (tenant_id, job_id, checked_at, baselined_at)
VALUES (app_current_tenant(), @job_id, now(), CASE WHEN @baselined::boolean THEN now() END)
ON CONFLICT (tenant_id, job_id) DO UPDATE SET checked_at = now(),
  baselined_at = coalesce(match_watch.baselined_at, excluded.baselined_at);

-- Who was found for a job, noted once (baseline: there before the job's first check, no alert).
-- name: AddMatchAlerts :execrows
INSERT INTO match_alert (tenant_id, job_id, candidate_id, baseline)
SELECT app_current_tenant(), @job_id, c, @baseline FROM unnest(@candidate_ids::text[]) AS c
ON CONFLICT (tenant_id, job_id, candidate_id) DO NOTHING;

-- The new possible candidates found for these jobs since then, newest first.
-- name: NewMatchAlerts :many
SELECT job_id, candidate_id, found_at FROM match_alert
WHERE job_id = ANY(@job_ids::text[]) AND NOT baseline AND found_at >= @since
ORDER BY found_at DESC, candidate_id;

-- Of those there all along, who is worth a call again for a job (1.278.0), marked once each: someone
-- new is told of as a new possible candidate, not here too.
-- name: MarkCallAgain :execrows
UPDATE match_alert SET again_at = now()
WHERE job_id = @job_id AND candidate_id = ANY(@candidate_ids::text[]) AND baseline AND again_at IS NULL;

-- Who was marked worth a call again for these jobs since then, newest first.
-- name: CallAgainMarked :many
SELECT job_id, candidate_id, again_at::timestamptz AS again_at FROM match_alert
WHERE job_id = ANY(@job_ids::text[]) AND again_at >= @since::timestamptz
ORDER BY again_at DESC, candidate_id;

-- Whom a job's owner was ever told of: as worth a call again, and when, or as a new possible candidate (again_at null).
-- name: ToldOfForJob :many
SELECT candidate_id, again_at FROM match_alert
WHERE job_id = @job_id AND (again_at IS NOT NULL OR NOT baseline);

-- The jobs the hourly check noted a candidate for (1.225.0), newest first.
-- name: MatchAlertJobsOf :many
SELECT job_id, found_at FROM match_alert
WHERE candidate_id = @candidate_id
ORDER BY found_at DESC, job_id
LIMIT 50;

-- The AI checks new profiles against open jobs by itself (1.252.0).
-- name: GetAutoSetting :many
SELECT enabled, daily_pairs, version, updated_at FROM match_auto_setting;

-- name: InsertAutoSetting :execrows
INSERT INTO match_auto_setting (tenant_id, enabled, daily_pairs, version, updated_by)
VALUES (app_current_tenant(), @enabled, @daily_pairs, 1, app_current_user())
ON CONFLICT (tenant_id) DO NOTHING;

-- name: UpdateAutoSetting :execrows
UPDATE match_auto_setting SET enabled = @enabled, daily_pairs = @daily_pairs, version = version + 1,
  updated_by = app_current_user(), updated_at = now()
WHERE version = @version;

-- The pairs checked by themselves in the last 24 hours (the day's cap).
-- name: AutoPairsToday :one
SELECT count(*)::int FROM match_pair_check WHERE automatic AND checked_at > now() - interval '24 hours';

-- name: AddPairCheck :exec
INSERT INTO match_pair_check (tenant_id, job_id, candidate_id, job_hash, cv_hash, automatic, search_id)
VALUES (app_current_tenant(), @job_id, @candidate_id, @job_hash, @cv_hash, @automatic, @search_id)
ON CONFLICT DO NOTHING;

-- One automatic check at a time in a company: what it may still send today
-- is read and spent under this lock (held to the end of the transaction).
-- name: LockAutoCheck :exec
SELECT pg_advisory_xact_lock(hashtextextended('match_auto:' || app_current_tenant(), 0));

-- The pairs an AI answer that failed was sent: not checked after all, and
-- not counted towards the day's cap.
-- name: ForgetPairChecks :exec
DELETE FROM match_pair_check WHERE search_id = @search_id;

-- Every text version each of these candidates was checked from for a job.
-- name: PairChecksForJob :many
SELECT candidate_id, job_hash, cv_hash FROM match_pair_check
WHERE job_id = @job_id AND candidate_id = ANY(@candidate_ids::text[]);

-- name: QueueAutoProfile :exec
INSERT INTO match_auto_profile (tenant_id, candidate_id) VALUES (app_current_tenant(), @candidate_id)
ON CONFLICT (tenant_id, candidate_id) DO UPDATE SET queued_at = now();

-- The candidates waiting at least that long, the longest first; and when the next one is due.
-- name: DueAutoProfiles :many
SELECT candidate_id FROM match_auto_profile WHERE queued_at <= @before ORDER BY queued_at, candidate_id LIMIT @row_limit
   FOR UPDATE SKIP LOCKED;

-- name: NextAutoProfile :many
SELECT queued_at FROM match_auto_profile ORDER BY queued_at LIMIT 1;

-- name: DoneAutoProfiles :exec
DELETE FROM match_auto_profile WHERE candidate_id = ANY(@candidate_ids::text[]);

-- name: ClearAutoProfiles :exec
DELETE FROM match_auto_profile;

-- name: AutoJobHash :many
SELECT job_hash FROM match_auto_job WHERE job_id = @job_id;

-- name: SetAutoJobHash :exec
INSERT INTO match_auto_job (tenant_id, job_id, job_hash) VALUES (app_current_tenant(), @job_id, @job_hash)
ON CONFLICT (tenant_id, job_id) DO UPDATE SET job_hash = excluded.job_hash, checked_at = now();

-- What possible candidates learned from the AI's scores (no row: nothing yet).
-- name: GetLearning :many
SELECT * FROM match_learning;

-- The jobs with AI scores to learn from, those the AI read last first.
-- name: JobsWithScores :many
SELECT job_id::text AS job_id FROM talent_search
WHERE job_id IS NOT NULL AND status = 'done' AND jsonb_array_length(results) > 0
GROUP BY talent_search.job_id ORDER BY max(finished_at) DESC, talent_search.job_id LIMIT @row_limit;

-- name: SaveLearning :exec
INSERT INTO match_learning (tenant_id, active, readings, jobs, agreement, before, off_by, space, learned, learned_at, due_at)
VALUES (app_current_tenant(), @active, @readings, @jobs, @agreement, @before, @off_by, @space, sqlc.narg(learned), now(), @due_at)
ON CONFLICT (tenant_id) DO UPDATE SET active = excluded.active, readings = excluded.readings, jobs = excluded.jobs,
  agreement = excluded.agreement, before = excluded.before, off_by = excluded.off_by, space = excluded.space,
  learned = excluded.learned, learned_at = excluded.learned_at, waits = 0, due_at = excluded.due_at;

-- Jobs still being read by meaning: tried again soon.
-- name: WaitToLearn :exec
INSERT INTO match_learning (tenant_id, waits, due_at) VALUES (app_current_tenant(), 1, @due_at)
ON CONFLICT (tenant_id) DO UPDATE SET waits = least(match_learning.waits + 1, 100), due_at = excluded.due_at;

-- What the scores of the AI for past jobs said beyond the numbers, all made anew at each learning.
-- name: JobMemories :many
SELECT job_id, whole, taste, people, points, above FROM match_memory ORDER BY job_id;

-- name: ForgetJobMemories :exec
DELETE FROM match_memory;

-- name: SaveJobMemory :exec
INSERT INTO match_memory (tenant_id, job_id, whole, taste, people, points, above)
VALUES (app_current_tenant(), @job_id, @whole::real[], @taste::real[], @people::text[], @points::real[], @above::real[]);
