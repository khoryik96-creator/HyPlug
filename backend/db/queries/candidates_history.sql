-- candidates: work history and education (candidate_work, candidate_education).

-- Work history and education, newest first.
-- name: ListWork :many
SELECT * FROM candidate_work WHERE candidate_id = @candidate_id ORDER BY position;

-- name: ListEducation :many
SELECT * FROM candidate_education WHERE candidate_id = @candidate_id ORDER BY position;

-- name: DeleteWork :exec
DELETE FROM candidate_work WHERE candidate_id = @candidate_id;

-- name: DeleteEducation :exec
DELETE FROM candidate_education WHERE candidate_id = @candidate_id;

-- name: InsertWork :exec
INSERT INTO candidate_work (tenant_id, candidate_id, position, title, company, start_date, end_date, is_current, description)
VALUES (app_current_tenant(), @candidate_id, @position, sqlc.narg(title), sqlc.narg(company), sqlc.narg(start_date),
        sqlc.narg(end_date), @is_current, sqlc.narg(description));

-- name: InsertEducation :exec
INSERT INTO candidate_education (tenant_id, candidate_id, position, qualification, institution, end_year)
VALUES (app_current_tenant(), @candidate_id, @position, sqlc.narg(qualification), sqlc.narg(institution), sqlc.narg(end_year));

-- A change to a candidate's own records (history) moves their version on, so
-- forms opened before it are stale. No row = stale version (or not found).
-- name: TouchCandidate :one
UPDATE candidate SET version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- Merging: the duplicate's history moves to the kept candidate only if the
-- kept one has none (histories are not interleaved).
-- name: MoveWorkIfNone :exec
UPDATE candidate_work AS m SET candidate_id = sqlc.arg(to_id)::text
WHERE m.candidate_id = sqlc.arg(from_id)::text
  AND NOT EXISTS (SELECT 1 FROM candidate_work w WHERE w.candidate_id = sqlc.arg(to_id)::text);

-- name: MoveEducationIfNone :exec
UPDATE candidate_education AS m SET candidate_id = sqlc.arg(to_id)::text
WHERE m.candidate_id = sqlc.arg(from_id)::text
  AND NOT EXISTS (SELECT 1 FROM candidate_education e WHERE e.candidate_id = sqlc.arg(to_id)::text);

-- What candidates do now, and how they are reached (who is worth a call again for a job, 1.278.0): their newest role still
-- going (with none marked as the present one, the newest without an end), beside the employer their profile names.
-- name: CandidatesNow :many
SELECT c.id, c.email, c.alt_email, c.availability, c.current_company, c.created_at, c.owner_id, w.company AS role_company, w.start_date AS role_since
FROM candidate c
LEFT JOIN LATERAL (
  SELECT h.company, h.start_date FROM candidate_work h
  WHERE h.candidate_id = c.id AND h.end_date IS NULL AND (h.is_current OR h.position = 0)
  ORDER BY h.is_current DESC, h.position LIMIT 1
) w ON true
WHERE c.id = ANY(@ids::text[]);
