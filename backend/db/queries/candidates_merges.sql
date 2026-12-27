-- Merges undone for 30 days (1.192.0, part 2): the duplicate is hidden as the
-- Bin hides a record (no Bin entry), and the merge keeps what puts it back.
-- Owned by the candidates module.

-- name: InsertMerge :one
INSERT INTO candidate_merge (tenant_id, kept_id, duplicate_id, kept_before, kept_after, filled, own, moved, merged_by, undo_until)
VALUES (app_current_tenant(), @kept_id, @duplicate_id, @kept_before, @kept_after, @filled::text[], @own, @moved,
        coalesce(app_current_user(), 'system'), @undo_until)
RETURNING id;

-- Merges and undos of the same candidates take turns: each holds the
-- candidates (in id order) until its transaction ends, so a second merge of a
-- duplicate waits, then finds them merged away.
-- name: LockCandidateMerging :exec
SELECT pg_advisory_xact_lock(hashtextextended('candidate merge ' || app_current_tenant() || ' ' || @candidate_id::text, 0));

-- The merge to undo or purge, held until the transaction ends.
-- name: LockMerge :one
SELECT * FROM candidate_merge WHERE id = @id FOR UPDATE;

-- Merges that can still be undone, newest first, with both names (the
-- duplicate is hidden: read with app.show_binned on), those into one kept
-- candidate when kept_id is given. Not those whose kept candidate is in the Bin.
-- name: ListMerges :many
SELECT m.id, m.kept_id, m.duplicate_id, m.merged_by, m.merged_at, m.undo_until,
       btrim(k.first_name || ' ' || k.last_name)::text AS kept_name,
       btrim(d.first_name || ' ' || d.last_name)::text AS duplicate_name
FROM candidate_merge m
JOIN candidate k ON k.id = m.kept_id AND k.binned_at IS NULL
JOIN candidate d ON d.id = m.duplicate_id
WHERE m.undo_until > now() AND (sqlc.narg(kept_id)::text IS NULL OR m.kept_id = sqlc.narg(kept_id)::text)
ORDER BY m.merged_at DESC, m.id DESC
LIMIT 200;

-- What a module moved in each merge into a candidate that can still be undone,
-- and into those merged into them in turn.
-- name: MovedIntoCandidate :many
WITH RECURSIVE chain AS (
  SELECT m.duplicate_id, m.moved, m.merged_at FROM candidate_merge m WHERE m.kept_id = @kept_id AND m.undo_until > now()
  UNION ALL SELECT m.duplicate_id, m.moved, m.merged_at FROM candidate_merge m JOIN chain c ON m.kept_id = c.duplicate_id WHERE m.undo_until > now())
SELECT (moved -> @module::text)::jsonb AS moved FROM chain WHERE moved -> @module::text IS NOT NULL
ORDER BY merged_at;

-- Who was merged into a candidate, and into those in turn.
-- name: MergedInto :many
WITH RECURSIVE chain AS (
  SELECT m.duplicate_id FROM candidate_merge m WHERE m.kept_id = @kept_id
  UNION SELECT m.duplicate_id FROM candidate_merge m JOIN chain c ON m.kept_id = c.duplicate_id)
SELECT duplicate_id FROM chain;

-- name: DeleteMerge :exec
DELETE FROM candidate_merge WHERE id = @id;

-- Merges whose 30 days are over, in every company (the upkeep).
-- name: MergesExpired :many
SELECT tenant_id::text AS tenant_id, id::text AS id FROM candidate_merges_expired(@max_count::integer);

-- Records in the Bin (and duplicates merged away) seen for the rest of the
-- transaction (on), or hidden again.
-- name: SetShowBinned :exec
SELECT set_config('app.show_binned', CASE WHEN @show::boolean THEN 'on' ELSE '' END, true);

-- The candidates module's own rows a merge moves, by id, and back.
-- name: MoveScreeningCallsNoted :many
UPDATE screening_call SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING id;

-- name: MoveScreeningCallsBack :many
UPDATE screening_call SET candidate_id = @to_id WHERE candidate_id = @from_id AND id = ANY(@ids::text[]) RETURNING id;

-- A candidate's work history and education as they are, to tell later
-- whether they changed (not their candidate).
-- name: WorkSnapshot :one
SELECT coalesce(jsonb_agg(to_jsonb(w) - 'candidate_id' - 'tenant_id' ORDER BY w.position), '[]'::jsonb)::jsonb AS rows
FROM candidate_work w WHERE w.candidate_id = @candidate_id;

-- name: EducationSnapshot :one
SELECT coalesce(jsonb_agg(to_jsonb(e) - 'candidate_id' - 'tenant_id' ORDER BY e.position), '[]'::jsonb)::jsonb AS rows
FROM candidate_education e WHERE e.candidate_id = @candidate_id;

-- name: SameWork :one
SELECT (coalesce(jsonb_agg(to_jsonb(w) - 'candidate_id' - 'tenant_id' ORDER BY w.position), '[]'::jsonb) = @want::jsonb)::boolean
FROM candidate_work w WHERE w.candidate_id = @candidate_id;

-- name: SameEducation :one
SELECT (coalesce(jsonb_agg(to_jsonb(e) - 'candidate_id' - 'tenant_id' ORDER BY e.position), '[]'::jsonb) = @want::jsonb)::boolean
FROM candidate_education e WHERE e.candidate_id = @candidate_id;

-- name: MoveWork :exec
UPDATE candidate_work SET candidate_id = @to_id::text WHERE candidate_id = @from_id::text;

-- name: MoveEducation :exec
UPDATE candidate_education SET candidate_id = @to_id::text WHERE candidate_id = @from_id::text;

-- The salary a merge moved goes back only as it came (its version).
-- name: MoveCompensationBack :execrows
UPDATE candidate_compensation SET candidate_id = @to_id WHERE candidate_id = @from_id AND version = @version;

-- Fields an undo empties again: who set them is forgotten.
-- name: ForgetFieldSources :exec
DELETE FROM candidate_field_source WHERE candidate_id = @candidate_id AND field = ANY(@fields::text[]);

-- Who set the fields a merge fills on the candidate kept, as it was before (a
-- field a person emptied, a CV's suggestion, a "Keep mine"): an undo puts it
-- back. (jsonb_populate_record(...)).*, as RestoreApplications does.
-- name: FieldSourcesSnapshot :one
SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.field), '[]'::jsonb)::jsonb AS rows
FROM candidate_field_source s WHERE s.candidate_id = @candidate_id AND s.field = ANY(@fields::text[]);

-- name: RestoreFieldSources :exec
INSERT INTO candidate_field_source SELECT (jsonb_populate_record(NULL::candidate_field_source, x)).* FROM jsonb_array_elements(@rows::jsonb) AS x;

-- Which candidate each of these duplicates was merged into, and that one
-- since, and so on, while the merge is kept (30 days): the Today list's
-- Archive opens the one kept. Each step deeper, the deepest is the one kept.
-- name: KeptOf :many
WITH RECURSIVE kept AS (
  SELECT m.duplicate_id, m.kept_id, 1 AS step FROM candidate_merge m WHERE m.duplicate_id = ANY(@ids::text[])
  UNION
  SELECT k.duplicate_id, m.kept_id, k.step + 1 FROM candidate_merge m JOIN kept k ON m.duplicate_id = k.kept_id WHERE k.step < 20
)
SELECT DISTINCT ON (duplicate_id) duplicate_id::text AS duplicate_id, kept_id::text AS kept_id FROM kept ORDER BY duplicate_id, step DESC;

-- The duplicates merged into a candidate, and into those, and so on, still
-- kept hidden for an undo: they go with the candidate when the candidate is
-- deleted for good (the Bin), so nothing of the person stays behind.
-- name: MergedAway :many
WITH RECURSIVE away AS (
  SELECT m.duplicate_id FROM candidate_merge m WHERE m.kept_id = @kept_id::text
  UNION
  SELECT m.duplicate_id FROM candidate_merge m JOIN away a ON m.kept_id = a.duplicate_id
)
SELECT duplicate_id::text FROM away;
