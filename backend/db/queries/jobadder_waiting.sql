-- Settings › JobAdder import's Waiting list (1.253.0): the companies,
-- contacts, jobs and placements waiting in the archive until made live
-- (held, and the contacts an earlier triage kept back), read-only. Never
-- jobadder_record_pay: pay and fees are not read here. Run inside a
-- tenant-scoped transaction.

-- The contacts waiting in each bucket, by their score of the record as it
-- is now (unsorted: never scored, or scored on an older extraction).
-- name: CountJobadderWaitingBuckets :many
SELECT coalesce(h.bucket, 'unsorted')::text AS bucket, count(*)::int AS n
FROM jobadder_record r
LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = r.record_sha256
WHERE r.entity = 'contacts' AND r.left_out IN ('held', 'triaged')
GROUP BY 1;

-- A page of the waiting records of a kind: every word in the name or email
-- (a job's title or company, a placement's candidate or job), of a bucket
-- (contacts; unsorted: none), companies and contacts by name, jobs and
-- placements newest first. matched: how many match, before the page.
-- name: ListJobadderWaiting :many
SELECT r.id, r.jobadder_id, r.record, r.left_out,
       h.bucket, h.score, h.reasons, h.last_active,
       h.jobs, h.placements,
       count(*) OVER ()::int AS matched
FROM jobadder_record r
-- jsonb refuses a NUL or a lone surrogate escape: such a record is listed, read
-- in Go, but not searched or sorted by its name.
CROSS JOIN LATERAL (SELECT CASE WHEN r.record ~ '\\u0000|\\u[dD][89abAB][0-9a-fA-F]{2}(?!\\u[dD][c-fC-F])|(?<!\\u[dD][89abAB][0-9a-fA-F]{2})\\u[dD][c-fC-F][0-9a-fA-F]{2}' THEN '{}'::jsonb ELSE r.record::jsonb END AS j) x
LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = r.record_sha256
WHERE r.entity = @entity::text
  AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
  AND (@bucket::text = '' OR (@bucket::text = 'unsorted' AND h.record_id IS NULL) OR h.bucket = @bucket::text)
  AND (cardinality(@words::text[]) = 0 OR app_normalize_text(CASE r.entity
        WHEN 'companies' THEN concat_ws(' ', x.j->>'name', x.j->>'legalName')
        WHEN 'contacts' THEN concat_ws(' ', x.j->>'firstName', x.j->>'lastName', x.j->>'email')
        WHEN 'jobs' THEN concat_ws(' ', x.j->>'jobTitle', x.j->>'title', x.j->'company'->>'name')
        ELSE concat_ws(' ', x.j->'candidate'->>'firstName', x.j->'candidate'->>'lastName', x.j->'candidate'->>'email',
                       x.j->'job'->>'jobTitle', x.j->'job'->>'title') END)
      LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w)))
ORDER BY CASE r.entity WHEN 'jobs' THEN coalesce(x.j->>'createdAt', x.j->>'dateCreated')
                       WHEN 'placements' THEN coalesce(x.j->>'startDate', x.j->>'createdAt') END DESC NULLS LAST,
         app_normalize_text(CASE r.entity
           WHEN 'companies' THEN x.j->>'name'
           WHEN 'contacts' THEN concat_ws(' ', x.j->>'firstName', x.j->>'lastName')
           ELSE '' END),
         r.id
OFFSET @row_offset LIMIT @row_limit;

-- One waiting record, with its contact's score (never its pay).
-- name: GetJobadderWaiting :one
SELECT r.id, r.entity, r.jobadder_id, r.record, r.left_out,
       h.bucket, h.score, h.reasons, h.last_active,
       h.jobs, h.placements
FROM jobadder_record r
LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = r.record_sha256
WHERE r.id = @id AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'));

-- The archive records of a kind with these JobAdder ids (a waiting
-- record's company or job, for its name), any state.
-- name: JobadderRecordsNamed :many
SELECT jobadder_id, record FROM jobadder_record WHERE entity = @entity AND jobadder_id = ANY(@jobadder_ids::text[]);

-- The archive people with these JobAdder ids (a placement's candidate, for
-- their name), not erased.
-- name: JobadderPeopleNamed :many
SELECT jobadder_id, first_name, last_name FROM jobadder_person WHERE jobadder_id = ANY(@jobadder_ids::text[]) AND erased_at IS NULL;
