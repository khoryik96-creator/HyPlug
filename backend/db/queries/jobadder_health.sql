-- Cleaning up migrated contacts (1.226.0): what the health rules read, and
-- what they found.

-- An entity's archive records, any state, a page at a time (the rules read
-- them all), as edited since, with the checksum of what is scored;
-- set_aside: left out of Make live, so not scored.
-- name: JobadderRecordsOf :many
SELECT r.id, r.jobadder_id, coalesce(r.edited_record, r.record)::text AS record, coalesce(r.scored_as, r.record_sha256)::text AS record_sha256,
       r.target_id, r.left_out, (r.set_aside_at IS NOT NULL)::boolean AS set_aside
FROM jobadder_record r
WHERE r.entity = @entity AND r.id > @after_id::text
ORDER BY r.id
LIMIT @row_limit;

-- name: PutJobadderContactHealth :exec
INSERT INTO jobadder_contact_health (record_id, tenant_id, bucket, score, reasons, email_status, last_active, jobs, placements, record_sha256)
VALUES (@record_id, app_current_tenant(), @bucket, @score, @reasons, @email_status, sqlc.narg(last_active), @jobs, @placements, @record_sha256::text)
ON CONFLICT (record_id) DO UPDATE SET bucket = excluded.bucket, score = excluded.score, reasons = excluded.reasons,
  email_status = excluded.email_status, last_active = excluded.last_active, jobs = excluded.jobs,
  placements = excluded.placements, record_sha256 = excluded.record_sha256, scored_at = now();

-- The scores of contacts made live since: they are HyPlug's now.
-- name: DropLiveJobadderContactHealth :exec
DELETE FROM jobadder_contact_health h USING jobadder_record r WHERE r.id = h.record_id AND r.target_id IS NOT NULL;

-- The buckets of these archive contacts, scored on the record as it is now
-- (none for one never scored, or scored on an older extraction).
-- name: JobadderContactBuckets :many
SELECT h.record_id, h.bucket FROM jobadder_contact_health h JOIN jobadder_record r ON r.id = h.record_id
WHERE h.record_id = ANY (@record_ids::text[]) AND h.record_sha256 = coalesce(r.scored_as, r.record_sha256);

-- The contacts a release may make live (held, or left out by triage):
-- how many have a score of their record as it is now, and how many not
-- (never scored, or scored on an older extraction or before an edit).
-- Those left out of Make live do not count.
-- name: CountJobadderContactScores :one
SELECT count(*) FILTER (WHERE h.record_sha256 = coalesce(r.scored_as, r.record_sha256))::int AS scored,
       count(*) FILTER (WHERE h.record_sha256 IS DISTINCT FROM coalesce(r.scored_as, r.record_sha256))::int AS not_scored
FROM jobadder_record r LEFT JOIN jobadder_contact_health h ON h.record_id = r.id
WHERE r.entity = 'contacts' AND r.target_id IS NULL AND r.left_out IN ('held', 'triaged')
  AND r.set_aside_at IS NULL;
