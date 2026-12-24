-- Bring in all (1.262.0), owned by the jobadder module: everyone left in the
-- archive brought into HyPlug in one run. Run inside a tenant-scoped
-- transaction.

-- name: CountJobadderToBring :one
SELECT count(*)::int FROM jobadder_person WHERE candidate_id IS NULL AND erased_at IS NULL;

-- What a run would copy: their résumés HyPlug takes (no larger than
-- @max_bytes), as many of each person's as a profile has room for (@kept,
-- the largest ones: at most this much), how many are Word files (each gets a
-- PDF copy), and who has a fix to decide on.
-- name: JobadderBringAllFiles :one
SELECT count(*)::int AS files, coalesce(sum(n.size_bytes), 0)::bigint AS bytes,
  count(*) FILTER (WHERE lower(n.file_name) ~ '\.docx?$')::int AS word_files,
  (SELECT count(DISTINCT x.person_id) FROM jobadder_cv_fix x JOIN jobadder_person w ON w.id = x.person_id
     WHERE w.candidate_id IS NULL AND w.erased_at IS NULL AND x.state = 'pending')::int AS fixes_waiting
FROM (
  SELECT f.size_bytes, f.file_name, row_number() OVER (PARTITION BY f.person_id ORDER BY f.size_bytes DESC, f.id) AS nth
  FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
  WHERE f.note_id IS NULL AND f.is_resume AND f.size_bytes <= @max_bytes::bigint AND p.candidate_id IS NULL AND p.erased_at IS NULL
) n
WHERE n.nth <= @kept::int;

-- name: InsertJobadderBringRun :one
INSERT INTO jobadder_bring_run (tenant_id, started_by, runs_as, people, total, per_minute, import_seen)
VALUES (app_current_tenant(), @user_id, @user_id, @people, @people, sqlc.narg(per_minute), @import_seen)
RETURNING *;

-- The run under way, else the last one (one at a time: the newest).
-- name: LastJobadderBringRun :one
SELECT * FROM jobadder_bring_run ORDER BY id DESC LIMIT 1;

-- name: GetJobadderBringRun :one
SELECT * FROM jobadder_bring_run WHERE id = @id;

-- name: LockJobadderBringRun :one
SELECT * FROM jobadder_bring_run WHERE id = @id FOR UPDATE;

-- A run waiting or running, for the upkeep that sees to its job.
-- name: JobadderBringRunGoing :one
SELECT id FROM jobadder_bring_run WHERE status IN ('queued', 'running');

-- A slice begins: its number, how many are left (people brought in by hand
-- or added by an import meanwhile counted), and the run's pace.
-- name: BeginJobadderBringSlice :one
UPDATE jobadder_bring_run r SET status = 'running', slice = slice + 1, updated_at = now(),
  waiting_for = CASE WHEN waiting_for IN ('batch', 'import') THEN NULL ELSE waiting_for END,
  waiting_since = CASE WHEN waiting_for IN ('batch', 'import') THEN NULL ELSE waiting_since END,
  total = made + joined + refused
    + (SELECT count(*) FROM jobadder_person p WHERE p.candidate_id IS NULL AND p.erased_at IS NULL)::int
    - (SELECT count(*) FROM jobadder_bring_refused f JOIN jobadder_person p ON p.id = f.person_id
        WHERE f.run_id = r.id AND p.candidate_id IS NULL AND p.erased_at IS NULL)::int,
  pace_since = @pace_since, pace_from = @pace_from, per_minute = sqlc.narg(per_minute)
WHERE r.id = @id
RETURNING *;

-- The next people of the walk, after the last one met, in the order of
-- jobadder_person_waiting_idx (each branch reads only its own rows of it):
-- the others of that moment, everyone active before it, then those never
-- active. Those this run refused are left out.
-- name: NextJobadderToBring :many
SELECT n.id, n.last_active_at FROM (
  SELECT r.id AS run_id, r.walk_id, CASE WHEN r.walk_id = '' THEN 'infinity'::timestamptz ELSE r.walk_at END AS walk_at
  FROM jobadder_bring_run r WHERE r.id = @run_id
) w CROSS JOIN LATERAL (
  (SELECT p.id, p.last_active_at, 1 AS part FROM jobadder_person p
   WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND p.last_active_at = w.walk_at AND p.id > w.walk_id
     AND NOT EXISTS (SELECT 1 FROM jobadder_bring_refused f WHERE f.run_id = w.run_id AND f.person_id = p.id)
   ORDER BY p.last_active_at DESC NULLS LAST, p.id LIMIT @people)
  UNION ALL
  (SELECT p.id, p.last_active_at, 2 AS part FROM jobadder_person p
   WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND p.last_active_at < w.walk_at
     AND NOT EXISTS (SELECT 1 FROM jobadder_bring_refused f WHERE f.run_id = w.run_id AND f.person_id = p.id)
   ORDER BY p.last_active_at DESC NULLS LAST, p.id LIMIT @people)
  UNION ALL
  (SELECT p.id, p.last_active_at, 3 AS part FROM jobadder_person p
   WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND p.last_active_at IS NULL
     AND p.id > CASE WHEN w.walk_at IS NULL THEN w.walk_id ELSE '' END
     AND NOT EXISTS (SELECT 1 FROM jobadder_bring_refused f WHERE f.run_id = w.run_id AND f.person_id = p.id)
   ORDER BY p.last_active_at DESC NULLS LAST, p.id LIMIT @people)
) n
ORDER BY n.part, n.last_active_at DESC NULLS LAST, n.id
LIMIT @people;

-- Someone was brought in, counted in the transaction that does it. No row:
-- another slice has the run now (this one does nothing more). unrefused:
-- how many refused before are in HyPlug with them (UnrefuseJobadderBring);
-- again: they were a failure tried once more, so the walk stays where it is.
-- owners: one made is whoever's it runs as.
-- name: CountJobadderBringMade :one
UPDATE jobadder_bring_run SET made = made + @made, joined = joined + @joined, files_added = files_added + @files,
  resumes_left = resumes_left + @resumes_left, to_review = to_review + @to_review,
  owners = CASE WHEN @made = 0 THEN owners
    ELSE jsonb_set(owners, ARRAY[runs_as], to_jsonb(coalesce((owners ->> runs_as)::int, 0) + @made)) END,
  refused = refused - @unrefused::int,
  walk_at = CASE WHEN @again::boolean THEN walk_at ELSE sqlc.narg(walk_at)::timestamptz END,
  walk_id = CASE WHEN @again::boolean THEN walk_id ELSE @walk_id::text END,
  failed_in_row = 0, waiting_for = NULL, waiting_since = NULL, updated_at = now()
WHERE id = @id AND slice = @slice
RETURNING status, failed_in_row;

-- Someone was not: refused (a row more, or none: the person was gone), and
-- how many failed one after another.
-- name: CountJobadderBringPassed :one
UPDATE jobadder_bring_run SET refused = refused + @refused,
  walk_at = CASE WHEN @again::boolean THEN walk_at ELSE sqlc.narg(walk_at)::timestamptz END,
  walk_id = CASE WHEN @again::boolean THEN walk_id ELSE @walk_id::text END,
  failed_in_row = CASE WHEN @again::boolean THEN failed_in_row WHEN @failed::boolean THEN failed_in_row + 1 ELSE 0 END,
  waiting_for = NULL, waiting_since = NULL, updated_at = now()
WHERE id = @id AND slice = @slice
RETURNING status, failed_in_row;

-- name: InsertJobadderBringRefused :execrows
INSERT INTO jobadder_bring_refused (tenant_id, run_id, person_id, code, message, candidate_id, failed)
VALUES (app_current_tenant(), @run_id, @person_id, @code, @message, sqlc.narg(candidate_id), @failed)
ON CONFLICT (run_id, person_id) DO NOTHING;

-- Those something went wrong with, to try once more.
-- name: JobadderBringToRetry :many
SELECT person_id FROM jobadder_bring_refused WHERE run_id = @run_id AND failed AND tries = 1 ORDER BY id LIMIT @people;

-- name: RetriedJobadderBringRefused :exec
UPDATE jobadder_bring_refused SET tries = tries + 1, code = @code, message = @message, candidate_id = sqlc.narg(candidate_id), failed = @failed
WHERE run_id = @run_id AND person_id = @person_id;

-- Those refused before who are this candidate now: themselves on a second
-- try, or as a JobAdder duplicate of the one just brought in.
-- name: UnrefuseJobadderBring :execrows
DELETE FROM jobadder_bring_refused f USING jobadder_person p
WHERE f.run_id = @run_id AND p.id = f.person_id AND p.candidate_id = @candidate_id::text;

-- name: DeleteJobadderBringRefused :execrows
DELETE FROM jobadder_bring_refused WHERE run_id = @run_id AND person_id = @person_id;

-- name: ListJobadderBringRefused :many
SELECT * FROM jobadder_bring_refused WHERE run_id = @run_id AND id > @after::text ORDER BY id LIMIT @lim;

-- The walk starts again from the top.
-- name: RestartJobadderBringWalk :exec
UPDATE jobadder_bring_run SET walk_at = NULL, walk_id = '', walk_from = made + joined + refused WHERE id = @id AND slice = @slice;

-- name: WaitJobadderBringRun :exec
UPDATE jobadder_bring_run SET waiting_since = CASE WHEN waiting_for = @waiting_for::text THEN waiting_since ELSE now() END,
  waiting_for = @waiting_for::text
WHERE id = @id AND status IN ('queued', 'running');

-- Paused by someone (paused_by), or by itself. Its pace is counted anew when it goes on.
-- name: PauseJobadderBringRun :execrows
UPDATE jobadder_bring_run SET status = 'paused', paused_why = @why::text, paused_by = sqlc.narg(paused_by), paused_at = now(),
  waiting_for = NULL, waiting_since = NULL, pace_since = NULL, updated_at = now()
WHERE id = @id AND status IN ('queued', 'running');

-- name: ResumeJobadderBringRun :one
UPDATE jobadder_bring_run SET status = 'queued', runs_as = @runs_as, import_seen = @import_seen, failed_in_row = 0, paused_why = NULL,
  paused_by = NULL, paused_at = NULL, pace_since = NULL, updated_at = now()
WHERE id = @id AND status = 'paused'
RETURNING *;

-- Stopped by someone (ended_by), or done: total is then what was done.
-- name: EndJobadderBringRun :one
UPDATE jobadder_bring_run SET status = @status, ended_by = sqlc.narg(ended_by), ended_at = now(), updated_at = now(),
  total = CASE WHEN @status = 'done' THEN made + joined + refused ELSE total END,
  paused_why = NULL, paused_by = NULL, paused_at = NULL, waiting_for = NULL, waiting_since = NULL, pace_since = NULL
WHERE id = @id AND status IN ('queued', 'running', 'paused')
RETURNING *;

-- The runs a user started, or went on with, that ended or paused since
-- then without them doing it: the bell tells them.
-- name: JobadderBringRunsToTell :many
SELECT * FROM jobadder_bring_run
WHERE (started_by = @user_id::text OR runs_as = @user_id::text)
  AND ((status = 'paused' AND paused_at >= @since AND paused_by IS DISTINCT FROM @user_id::text)
    OR (status IN ('done', 'stopped') AND ended_at >= @since AND ended_by IS DISTINCT FROM @user_id::text))
ORDER BY id DESC LIMIT 20;
