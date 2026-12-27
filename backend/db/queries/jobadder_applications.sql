-- Queries owned by the jobadder module: JobAdder's job applications (1.286.0),
-- kept in jobadder_record. Run inside a tenant-scoped transaction.

-- Who in HyPlug has applications to put on a live job: every one JobAdder
-- has of them there that is no HyPlug application yet.
-- name: JobadderCandidatesToPut :many
SELECT DISTINCT p.candidate_id::text AS candidate_id
FROM jobadder_record r
JOIN jobadder_person p ON p.jobadder_id = r.person_ref AND p.candidate_id IS NOT NULL AND p.erased_at IS NULL
JOIN jobadder_record j ON j.entity = 'jobs' AND j.jobadder_id = r.job_ref AND j.target_id IS NOT NULL
WHERE r.entity = 'applications' AND r.target_id IS NULL AND r.left_out IS NULL
ORDER BY 1;

-- Those of one of them, each with its HyPlug job.
-- name: JobadderApplicationsToPut :many
SELECT r.id, coalesce(r.edited_record, r.record) AS record, j.target_id::text AS job_id
FROM jobadder_person p
JOIN jobadder_record r ON r.entity = 'applications' AND r.person_ref = p.jobadder_id AND r.target_id IS NULL AND r.left_out IS NULL
JOIN jobadder_record j ON j.entity = 'jobs' AND j.jobadder_id = r.job_ref AND j.target_id IS NOT NULL
WHERE p.candidate_id = @candidate_id::text AND p.erased_at IS NULL
ORDER BY r.id;

-- name: SetJobadderApplicationPut :exec
UPDATE jobadder_record SET target_id = @target_id::text WHERE id = @id AND entity = 'applications';

-- An archive person's applications, the newest first, each with the HyPlug
-- application it is and the HyPlug job (none: not live).
-- name: JobadderPersonApplications :many
SELECT r.id, r.jobadder_id, coalesce(r.edited_record, r.record) AS record, r.target_id, j.target_id AS job_id
FROM jobadder_record r
LEFT JOIN jobadder_record j ON j.entity = 'jobs' AND j.jobadder_id = r.job_ref
WHERE r.entity = 'applications' AND r.person_ref = @person_ref::text
ORDER BY r.list_date DESC NULLS LAST, r.id DESC;

-- People deleted for good: their applications go from the archive too (their
-- pay fields with them); a later import leaves those out.
-- name: DeleteJobadderApplicationsOf :exec
DELETE FROM jobadder_record r
WHERE r.entity = 'applications' AND r.person_ref IN (SELECT p.jobadder_id FROM jobadder_person p WHERE p.id = ANY(@person_ids::text[]));

-- Whose some kept applications are in HyPlug, and on which job, as they are
-- now ('': none).
-- name: JobadderApplicationsOn :many
SELECT r.id, coalesce(p.candidate_id, '')::text AS candidate_id, coalesce(j.target_id, '')::text AS job_id
FROM jobadder_record r
LEFT JOIN jobadder_person p ON p.jobadder_id = r.person_ref
LEFT JOIN jobadder_record j ON j.entity = 'jobs' AND j.jobadder_id = r.job_ref
WHERE r.entity = 'applications' AND r.id = ANY(@ids::text[]);
