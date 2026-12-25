-- Settings › JobAdder import's Waiting list (1.254.0): the companies,
-- contacts, jobs and placements waiting in the archive until made live
-- (held, and the contacts an earlier triage kept back), and those someone
-- left out of it (set_aside_at), as edited since (00348). Never
-- jobadder_record_pay: pay and fees are not read here. Run inside a
-- tenant-scoped transaction.

-- The contacts waiting (or left out) in each bucket, by their score of the
-- record as it is now (unsorted: never scored, or scored on an older extraction).
-- name: CountJobadderWaitingBuckets :many
SELECT coalesce(h.bucket, 'unsorted')::text AS bucket, count(*)::int AS n
FROM jobadder_record r
LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = coalesce(r.scored_as, r.record_sha256)
WHERE r.entity = 'contacts' AND r.left_out IN ('held', 'triaged')
  AND (r.set_aside_at IS NOT NULL) = @set_aside::boolean
GROUP BY 1;

-- How many records of each kind someone left out of Make live.
-- name: CountJobadderSetAside :many
SELECT entity, count(*)::int AS n FROM jobadder_record WHERE set_aside_at IS NOT NULL GROUP BY entity;

-- A page of the waiting (or left out) records of a kind: every word in what
-- the row shows (a company's or contact's name, a contact's email, a job's title or
-- company, a placement's candidate, job or company), looked up in the
-- company's, job's or person's own archive record too when the record gives
-- only its id; never a candidate deleted for good in HyPlug. Of a bucket
-- (contacts; unsorted: none), companies and contacts by name, jobs and
-- placements newest first. matched: how many match, before the page.
-- The page's ids come first, from the keys read when each record was
-- written (00340); only their records are read then. (@entity, not
-- r.entity, in the lookups: known before the first record, a kind that has
-- none to make is searched without planning for them.)
-- only_ids: just these (companies by their category or LinkedIn page, read
-- in Go: JobadderWaitingCompanies); narrowed: whether to.
-- name: ListJobadderWaiting :many
WITH page AS MATERIALIZED (
  SELECT r.id, row_number() OVER w AS place, count(*) OVER ()::int AS matched
  FROM jobadder_record r
  LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = coalesce(r.scored_as, r.record_sha256)
  WHERE r.entity = @entity::text
    AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
    AND (r.set_aside_at IS NOT NULL) = @set_aside::boolean
    AND (NOT @narrowed::boolean OR r.id = ANY(@only_ids::text[]))
    AND (@bucket::text = '' OR (@bucket::text = 'unsorted' AND h.record_id IS NULL) OR h.bucket = @bucket::text)
    AND (cardinality(@words::text[]) = 0 OR concat_ws(' ', r.list_words,
          (SELECT c.list_words FROM jobadder_record c
           WHERE @entity::text IN ('jobs', 'placements') AND c.entity = 'companies' AND c.jobadder_id = r.company_ref),
          (SELECT concat_ws(' ', j.list_words, c.list_words) FROM jobadder_record j
           LEFT JOIN jobadder_record c ON c.entity = 'companies' AND c.jobadder_id = j.company_ref
           WHERE @entity::text = 'placements' AND j.entity = 'jobs' AND j.jobadder_id = r.job_ref),
          CASE WHEN @entity::text = 'placements' THEN coalesce(
            (SELECT CASE WHEN p.erased_at IS NULL THEN concat_ws(' ', r.person_words, p.search_text) ELSE '' END
             FROM jobadder_person p WHERE p.jobadder_id = r.person_ref), r.person_words) END)
        LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w)))
  WINDOW w AS (ORDER BY r.list_date DESC NULLS LAST, r.list_name, r.id)
  ORDER BY place
  OFFSET @row_offset LIMIT @row_limit
)
SELECT r.id, r.jobadder_id, coalesce(r.edited_record, r.record)::text AS record, r.left_out,
       (r.edits IS NOT NULL)::boolean AS edited, r.set_aside_by, r.set_aside_at,
       h.bucket, h.score, h.reasons, h.last_active,
       h.jobs, h.placements, page.matched
FROM page
JOIN jobadder_record r ON r.id = page.id
LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = coalesce(r.scored_as, r.record_sha256)
ORDER BY page.place;

-- One waiting or left out record as JobAdder sent it and as edited, with
-- its contact's score (never its pay).
-- name: GetJobadderWaiting :one
SELECT r.id, r.entity, r.jobadder_id, r.record AS sent, coalesce(r.edited_record, r.record)::text AS record, r.record_sha256, r.left_out,
       r.edits, r.edit_version, r.edited_by, r.edited_at, r.set_aside_by, r.set_aside_at,
       h.bucket, h.score, h.reasons, h.last_active,
       h.jobs, h.placements
FROM jobadder_record r
LEFT JOIN jobadder_contact_health h ON h.record_id = r.id AND h.record_sha256 = coalesce(r.scored_as, r.record_sha256)
WHERE r.id = @id AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'));

-- The archive records of a kind with these JobAdder ids (a waiting record's
-- company, job or contact: its name, and whether it goes live), any state,
-- as edited; set_aside: left out of Make live.
-- name: JobadderRecordsNamed :many
SELECT r.id, r.jobadder_id, coalesce(r.edited_record, r.record)::text AS record, r.target_id, r.left_out, (r.set_aside_at IS NOT NULL)::boolean AS set_aside
FROM jobadder_record r
WHERE r.entity = @entity AND r.jobadder_id = ANY(@jobadder_ids::text[]);

-- The archive people with these JobAdder ids (a placement's candidate, for
-- their name), and whether they were deleted for good in HyPlug.
-- name: JobadderPeopleNamed :many
SELECT jobadder_id, first_name, last_name, (erased_at IS NOT NULL)::boolean AS erased
FROM jobadder_person WHERE jobadder_id = ANY(@jobadder_ids::text[]);

-- Every waiting (or left out) company, to read its category and LinkedIn page.
-- name: JobadderWaitingCompanies :many
SELECT id, coalesce(edited_record, record)::text AS record FROM jobadder_record
WHERE entity = 'companies' AND left_out = 'held' AND (set_aside_at IS NOT NULL) = @set_aside::boolean;
