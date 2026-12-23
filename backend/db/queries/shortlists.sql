-- Queries owned by the shortlists module. Run inside a tenant-scoped transaction.

-- name: InsertShortlist :one
INSERT INTO client_shortlist (tenant_id, token_hash, job_id, message, expires_at, emailed_to, created_by)
VALUES (app_current_tenant(), @token_hash, @job_id, sqlc.narg(message), @expires_at, sqlc.narg(emailed_to), app_current_user())
RETURNING *;

-- name: InsertShortlistCandidate :one
INSERT INTO client_shortlist_candidate (tenant_id, shortlist_id, position, application_id, candidate_id, document_id, blind, label, name_hidden, note, note_has_salary)
VALUES (app_current_tenant(), @shortlist_id, @position, @application_id, @candidate_id, @document_id, @blind, @label, @name_hidden, sqlc.narg(note), @note_has_salary)
RETURNING *;

-- name: GetShortlist :one
SELECT * FROM client_shortlist WHERE id = @id;

-- name: LockShortlist :one
SELECT * FROM client_shortlist WHERE id = @id FOR UPDATE;

-- name: ShortlistByToken :one
SELECT * FROM client_shortlist WHERE token_hash = @token_hash;

-- name: LockShortlistByToken :one
SELECT * FROM client_shortlist WHERE token_hash = @token_hash FOR UPDATE;

-- name: JobShortlists :many
SELECT * FROM client_shortlist WHERE job_id = @job_id ORDER BY created_at DESC, id DESC LIMIT 50;

-- name: ShortlistCandidates :many
SELECT * FROM client_shortlist_candidate WHERE shortlist_id = ANY (@shortlist_ids::text[]) ORDER BY shortlist_id, position;

-- name: LockShortlistCandidate :one
SELECT * FROM client_shortlist_candidate WHERE id = @id AND shortlist_id = @shortlist_id FOR UPDATE;

-- A first answer, or one after a question. stage_before/step_before/stage_after:
-- where the answer moved the application (NULL: it did not move); version_after:
-- the application's version once moved (a move made since changes it);
-- stage_since_before: when it had entered the stage it left.
-- name: AnswerShortlistCandidate :one
UPDATE client_shortlist_candidate SET decision = @decision, comment = sqlc.narg(comment), answered_at = now(),
  stage_before = sqlc.narg(stage_before), step_before = sqlc.narg(step_before), stage_after = sqlc.narg(stage_after),
  version_after = sqlc.narg(version_after), stage_since_before = sqlc.narg(stage_since_before)
WHERE id = @id AND (decision IS NULL OR decision = 'question')
RETURNING *;

-- "Change my answer": the answer is taken back (the client may answer again);
-- which one, and when, is kept for the recruiter's bell.
-- name: TakeBackShortlistAnswer :one
UPDATE client_shortlist_candidate SET changed_from = decision, changed_at = now(),
  decision = NULL, comment = NULL, answered_at = NULL, stage_before = NULL, step_before = NULL, stage_after = NULL,
  version_after = NULL, stage_since_before = NULL
WHERE id = @id AND decision IS NOT NULL
RETURNING *;

-- Marks a visit; the first one sets opened_at. Returns whether it was the first.
-- name: MarkShortlistOpened :one
UPDATE client_shortlist SET opened_at = coalesce(opened_at, now()), last_opened_at = now()
WHERE id = @id
RETURNING (opened_at = last_opened_at)::boolean AS first;

-- name: RevokeShortlist :one
UPDATE client_shortlist SET revoked_at = now(), revoked_by = app_current_user()
WHERE id = @id AND revoked_at IS NULL
RETURNING *;

-- The public page knows only the token: its company, outside any tenant scope.
-- name: ShortlistTenant :one
SELECT tenant_id::text AS tenant_id, tenant_name::text AS tenant_name FROM app_client_shortlist_tenant(@token_hash::text);

-- Which of some applications are on a client link (merging candidates keeps them).
-- name: ApplicationsOnLinks :many
SELECT DISTINCT application_id::text FROM client_shortlist_candidate WHERE application_id = ANY(@application_ids::text[]);

-- The client's answers on links a user sent, since a moment (their bell): the
-- decision (empty when taken back since), and the one taken back last (empty: none).
-- name: AnswersOnLinksBy :many
SELECT c.id, c.application_id, c.candidate_id, s.job_id, coalesce(c.decision, '')::text AS decision, coalesce(c.comment, '')::text AS comment,
  coalesce(c.changed_from, '')::text AS changed_from, greatest(c.answered_at, c.changed_at)::timestamptz AS answered_at
FROM client_shortlist_candidate c JOIN client_shortlist s ON s.id = c.shortlist_id
WHERE s.created_by = @user_id AND greatest(c.answered_at, c.changed_at) >= @since
ORDER BY greatest(c.answered_at, c.changed_at) DESC LIMIT 100;

-- The client's answers since then on links about some jobs made by others
-- (those whose maker is no longer on the team: the job's owner hears instead).
-- name: AnswersOnJobLinks :many
SELECT c.id, c.application_id, c.candidate_id, s.job_id, s.created_by, coalesce(c.decision, '')::text AS decision, coalesce(c.comment, '')::text AS comment,
  coalesce(c.changed_from, '')::text AS changed_from, greatest(c.answered_at, c.changed_at)::timestamptz AS answered_at
FROM client_shortlist_candidate c JOIN client_shortlist s ON s.id = c.shortlist_id
WHERE s.job_id = ANY (@job_ids::text[]) AND s.created_by <> @user_id AND greatest(c.answered_at, c.changed_at) >= @since
ORDER BY greatest(c.answered_at, c.changed_at) DESC LIMIT 100;

-- The Today list (1.191.0): the links a user sent that the client first
-- opened before then and has answered none of (nor taken an answer back
-- since then: a client changing their mind is not quiet), still open, with
-- how many candidates wait on each (the longest quiet first).
-- name: QuietLinksBy :many
SELECT s.id, s.job_id, s.emailed_to, s.opened_at::timestamptz AS opened_at, s.last_opened_at::timestamptz AS last_opened_at,
  count(c.id)::integer AS waiting
FROM client_shortlist s JOIN client_shortlist_candidate c ON c.shortlist_id = s.id
WHERE s.created_by = @user_id AND s.revoked_at IS NULL AND s.expires_at > now()
  AND s.opened_at IS NOT NULL AND s.opened_at < @opened_before
GROUP BY s.id
HAVING bool_and(c.decision IS NULL) AND coalesce(max(c.changed_at), '-infinity') < @opened_before
ORDER BY s.opened_at, s.id
LIMIT 50;

-- A candidate merge that can be undone for 30 days (1.192.0): the places on
-- links it moved, by id, and only those back.
-- name: MoveShortlistCandidatesNoted :many
UPDATE client_shortlist_candidate SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING id;

-- name: MoveShortlistCandidatesBack :many
UPDATE client_shortlist_candidate SET candidate_id = @to_id WHERE candidate_id = @from_id AND id = ANY(@ids::text[]) RETURNING id;

-- The links some CVs are or were on: when each was made, who made it and for
-- whom, and when the client first opened it (cvformats: CVs that showed contact details).
-- name: LinksWithCVs :many
SELECT DISTINCT c.document_id::text AS document_id, s.id, s.job_id, s.emailed_to, s.created_by, s.created_at, s.opened_at
FROM client_shortlist_candidate c JOIN client_shortlist s ON s.id = c.shortlist_id
WHERE c.document_id = ANY(@document_ids::text[])
ORDER BY s.created_at, s.id LIMIT 5000;

-- A CV replaced by the same one without contact details takes its place on links.
-- name: ReplaceCVOnLinks :exec
UPDATE client_shortlist_candidate SET document_id = @to_id::text WHERE document_id = @from_id::text;
