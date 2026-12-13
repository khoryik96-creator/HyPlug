-- Queries owned by the problems module. Run inside a tenant-scoped transaction.

-- name: SeeProblemAgain :one
-- A problem seen again: counted, with its latest (cleaned) message and detail.
UPDATE problem
   SET times = times + 1, last_seen = now(), message = @message, detail = @detail
 WHERE fingerprint = @fingerprint
RETURNING id;

-- name: ProblemRoom :one
-- Whether a new problem may be kept: how many this person added in the last
-- day, and how many the company keeps.
SELECT (SELECT count(*) FROM problem p WHERE p.created_by = app_current_user() AND p.first_seen > now() - interval '1 day')::int AS by_person,
       (SELECT count(*) FROM problem)::int AS kept;

-- name: InsertProblem :one
-- A new problem (one recorded meanwhile by another request is counted instead).
INSERT INTO problem (tenant_id, fingerprint, signature, kind, message, route, version, detail, created_by)
VALUES (app_current_tenant(), @fingerprint, @signature, @kind, @message, @route, @version, @detail, app_current_user())
ON CONFLICT (tenant_id, fingerprint) DO UPDATE
   SET times = problem.times + 1, last_seen = now(), message = EXCLUDED.message, detail = EXCLUDED.detail
RETURNING id, (xmax = 0)::boolean AS inserted;

-- name: AddProblemPerson :exec
INSERT INTO problem_person (tenant_id, problem_id, user_id)
VALUES (app_current_tenant(), @problem_id, app_current_user())
ON CONFLICT DO NOTHING;

-- name: ListProblems :many
-- The new ones first (first seen on @version, never on another before), then
-- by when they were last seen.
SELECT p.id, p.kind, p.message, p.route, p.version, p.detail, p.times, p.first_seen, p.last_seen,
       (SELECT count(*) FROM problem_person pp WHERE pp.problem_id = p.id)::int AS people,
       (p.version = @version::text AND NOT EXISTS (
          SELECT 1 FROM problem o WHERE o.signature = p.signature AND o.version <> p.version AND o.first_seen < p.first_seen
       ))::boolean AS is_new
  FROM problem p
 ORDER BY is_new DESC, p.last_seen DESC
 LIMIT 200;

-- name: ProblemsNewSince :one
SELECT count(DISTINCT p.id)::int AS problems, count(DISTINCT pp.user_id)::int AS people
  FROM problem p
  LEFT JOIN problem_person pp ON pp.problem_id = p.id
 WHERE p.version = @version::text
   AND NOT EXISTS (SELECT 1 FROM problem o WHERE o.signature = p.signature AND o.version <> p.version AND o.first_seen < p.first_seen);

-- name: PruneProblems :one
-- Over every company (no tenant scope needed: problem_prune is the
-- database's own), the problems not seen for keep_seconds, a batch at a time.
SELECT problem_prune(make_interval(secs => @keep_seconds::float8))::int AS pruned;
