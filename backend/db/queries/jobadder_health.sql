-- Cleaning up migrated contacts (1.226.0): what the health rules read, and
-- what they found.

-- An entity's archive records, any state, a page at a time (the rules read them all).
-- name: JobadderRecordsOf :many
SELECT id, jobadder_id, record, target_id, left_out FROM jobadder_record
WHERE entity = @entity AND id > @after_id::text
ORDER BY id
LIMIT @row_limit;

-- name: PutJobadderContactHealth :exec
INSERT INTO jobadder_contact_health (record_id, tenant_id, bucket, score, reasons, email_status, last_active, jobs, placements)
VALUES (@record_id, app_current_tenant(), @bucket, @score, @reasons, @email_status, sqlc.narg(last_active), @jobs, @placements)
ON CONFLICT (record_id) DO UPDATE SET bucket = excluded.bucket, score = excluded.score, reasons = excluded.reasons,
  email_status = excluded.email_status, last_active = excluded.last_active, jobs = excluded.jobs,
  placements = excluded.placements, scored_at = now();

-- A contact made live since: no longer scored.
-- name: DropJobadderContactHealth :exec
DELETE FROM jobadder_contact_health WHERE record_id = ANY (@record_ids::text[]);

-- The buckets of these archive contacts (none for one never scored).
-- name: JobadderContactBuckets :many
SELECT record_id, bucket FROM jobadder_contact_health WHERE record_id = ANY (@record_ids::text[]);

-- How many in each bucket.
-- name: CountJobadderContactBuckets :many
SELECT bucket, count(*)::integer AS contacts FROM jobadder_contact_health GROUP BY bucket ORDER BY bucket;
