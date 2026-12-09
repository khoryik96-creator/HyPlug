-- Queries owned by the leads module. Run inside a tenant-scoped transaction.

-- name: ListSources :many
SELECT * FROM lead_source ORDER BY lower(name), id LIMIT 500;

-- name: GetSource :one
SELECT * FROM lead_source WHERE id = @id;

-- name: InsertSource :one
INSERT INTO lead_source (tenant_id, kind, identifier, name, company_id, next_check_at, created_by)
VALUES (app_current_tenant(), @kind, @identifier, @name, sqlc.narg(company_id), @next_check_at, app_current_user())
RETURNING *;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdateSource :one
UPDATE lead_source SET name = @name, company_id = sqlc.narg(company_id), active = @active,
  next_check_at = sqlc.narg(next_check_at), version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- name: ScheduleCheck :one
UPDATE lead_source SET next_check_at = @next_check_at WHERE id = @id RETURNING *;

-- name: RecordCheck :exec
UPDATE lead_source SET last_checked_at = now(), last_error = sqlc.narg(last_error), open_leads = @open_leads,
  next_check_at = sqlc.narg(next_check_at), name = @name
WHERE id = @id;

-- name: DeleteSource :execrows
DELETE FROM lead_source WHERE id = @id;

-- name: SourceLeads :many
SELECT * FROM job_lead WHERE source_id = @source_id;

-- No row returned: the ad (url_key) is a lead already (see LeadByURLKey).
-- name: InsertLead :one
INSERT INTO job_lead (tenant_id, source_id, source_kind, external_id, company_name, company_id, title, location, url, url_key, origin, posted_at, notes, created_by)
VALUES (app_current_tenant(), sqlc.narg(source_id), sqlc.narg(source_kind), sqlc.narg(external_id), @company_name, sqlc.narg(company_id),
        @title, sqlc.narg(location), sqlc.narg(url), sqlc.narg(url_key), @origin, sqlc.narg(posted_at), sqlc.narg(notes), app_current_user())
ON CONFLICT (tenant_id, url_key) WHERE url_key IS NOT NULL DO NOTHING
RETURNING *;

-- The lead for an ad (its url_key), if there is one.
-- name: LeadByURLKey :one
SELECT * FROM job_lead WHERE url_key = @url_key;

-- A lead saved by hand that a source now lists becomes that source's opening
-- (it is closed when the source stops listing it); how it came in stays.
-- name: AdoptLead :execrows
UPDATE job_lead SET source_id = @source_id, source_kind = @source_kind, external_id = @external_id,
  last_seen_at = now(), closed_at = NULL, posted_at = coalesce(posted_at, sqlc.narg(posted_at)),
  version = version + 1, updated_at = now()
WHERE id = @id AND source_id IS NULL;

-- An opening seen again: still listed (reopened if it had closed), with its latest details.
-- name: SeenLead :exec
UPDATE job_lead SET last_seen_at = now(), closed_at = NULL, title = @title, location = sqlc.narg(location), url = sqlc.narg(url),
  company_name = @company_name
WHERE id = @id;

-- A source's opening keeps the key of the ad's address as it is now (none
-- when it has no address of its own), unless another lead has that key.
-- name: SetLeadURLKey :exec
UPDATE job_lead l SET url_key = sqlc.narg(url_key)
WHERE l.id = @id AND l.url_key IS DISTINCT FROM sqlc.narg(url_key)
  AND NOT EXISTS (SELECT 1 FROM job_lead o WHERE o.url_key = sqlc.narg(url_key) AND o.id <> l.id);

-- name: CloseLead :exec
UPDATE job_lead SET closed_at = now() WHERE id = @id AND closed_at IS NULL;

-- name: GetLead :one
SELECT * FROM job_lead WHERE id = @id;

-- Newest first, a page at a time (cursor: the last id of the page before).
-- name: ListLeads :many
SELECT sqlc.embed(l), (f.lead_id IS NOT NULL)::boolean AS favorite
FROM job_lead l
LEFT JOIN job_lead_favorite f ON f.tenant_id = l.tenant_id AND f.lead_id = l.id AND f.user_id = app_current_user()
WHERE (sqlc.narg(status)::text IS NULL OR l.status = sqlc.narg(status))
  AND (sqlc.narg(source_id)::text IS NULL OR l.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(origin)::text IS NULL OR l.origin = sqlc.narg(origin))
  AND (sqlc.narg(open)::boolean IS NULL OR (l.closed_at IS NULL) = sqlc.narg(open))
  AND (sqlc.narg(q)::text IS NULL OR l.company_name ILIKE '%' || sqlc.narg(q) || '%' OR l.title ILIKE '%' || sqlc.narg(q) || '%')
  AND (NOT @favorites::boolean OR f.lead_id IS NOT NULL)
  -- Found for a candidate: the match's row-level security hides candidates
  -- the caller may not see, so then nothing is listed.
  AND (sqlc.narg(candidate_id)::text IS NULL OR EXISTS (SELECT 1 FROM job_lead_match m
    WHERE m.lead_id = l.id AND m.candidate_id = sqlc.narg(candidate_id) AND m.saved_at IS NOT NULL))
  AND (sqlc.narg(cursor)::text IS NULL OR l.id < sqlc.narg(cursor))
ORDER BY l.id DESC
LIMIT @row_limit;

-- name: LeadFavorite :one
SELECT EXISTS (SELECT 1 FROM job_lead_favorite WHERE lead_id = @lead_id AND user_id = app_current_user())::boolean AS favorite;

-- name: AddLeadFavorite :execrows
INSERT INTO job_lead_favorite (tenant_id, user_id, lead_id)
SELECT tenant_id, app_current_user(), id FROM job_lead WHERE id = @lead_id
ON CONFLICT DO NOTHING;

-- name: RemoveLeadFavorite :execrows
DELETE FROM job_lead_favorite WHERE lead_id = @lead_id AND user_id = app_current_user();

-- name: GetLeadEvidence :one
SELECT * FROM job_lead_evidence WHERE lead_id = @lead_id;

-- An ad's text; text saved already is replaced only when asked (replace) and
-- different, so its saved time is when that text was saved.
-- name: SaveLeadEvidence :exec
INSERT INTO job_lead_evidence (tenant_id, lead_id, description, truncated)
VALUES (app_current_tenant(), @lead_id, @description, @truncated)
ON CONFLICT (lead_id) DO UPDATE SET description = EXCLUDED.description, truncated = EXCLUDED.truncated, observed_at = now()
WHERE @replace::boolean AND job_lead_evidence.description IS DISTINCT FROM EXCLUDED.description;

-- What a capture adds to a lead already saved: details it lacked. Nothing
-- added, the lead is as it was (same version: a panel open on it can still save).
-- name: FillLead :one
UPDATE job_lead SET location = coalesce(location, sqlc.narg(location)), posted_at = coalesce(posted_at, sqlc.narg(posted_at)),
  version = version + CASE WHEN (location IS NULL AND sqlc.narg(location)::text IS NOT NULL)
    OR (posted_at IS NULL AND sqlc.narg(posted_at)::timestamptz IS NOT NULL) THEN 1 ELSE 0 END,
  updated_at = CASE WHEN (location IS NULL AND sqlc.narg(location)::text IS NOT NULL)
    OR (posted_at IS NULL AND sqlc.narg(posted_at)::timestamptz IS NOT NULL) THEN now() ELSE updated_at END
WHERE id = @id
RETURNING *;

-- name: UpdateLead :one
UPDATE job_lead SET status = @status, notes = sqlc.narg(notes), company_id = sqlc.narg(company_id), follow_up_on = sqlc.narg(follow_up_on),
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- Merging duplicate companies: leads and lead sources linked to the duplicate go to the one kept.
-- name: MoveCompanyLeads :exec
UPDATE job_lead SET company_id = @to_id WHERE company_id = @from_id;

-- name: MoveCompanyLeadSources :exec
UPDATE lead_source SET company_id = @to_id WHERE company_id = @from_id;

-- Lead finder (see 00266_lead_finder.sql).

-- The run the caller has going (queued), if any.
-- name: GoingRun :one
SELECT id FROM lead_run WHERE created_by = app_current_user() AND status = 'queued' LIMIT 1;

-- name: InsertRun :one
INSERT INTO lead_run (tenant_id, candidate_id, document_id, input, created_by)
VALUES (app_current_tenant(), @candidate_id, @document_id, @input, app_current_user())
RETURNING *;

-- name: GetRun :one
SELECT * FROM lead_run WHERE id = @id;

-- Newest first.
-- name: ListRuns :many
SELECT * FROM lead_run
WHERE (sqlc.narg(candidate_id)::text IS NULL OR candidate_id = sqlc.narg(candidate_id))
ORDER BY id DESC
LIMIT @row_limit;

-- name: FinishRun :exec
UPDATE lead_run SET status = 'done', role = sqlc.narg(role), titles = @titles, warning = sqlc.narg(warning),
  looked = @looked, found = @found, finished_at = now()
WHERE id = @id;

-- name: FailRun :exec
UPDATE lead_run SET status = 'failed', error = @error, finished_at = now()
WHERE id = @id AND status = 'queued';

-- The company's open leads Lead finder looks at (newest first), with the
-- start of each ad's text; leads ignored for the candidate before, and leads
-- set to ignored, are left out.
-- name: FinderLeads :many
SELECT l.id, l.title, l.company_name, l.location, l.url, l.source_kind, l.posted_at, l.first_seen_at,
  coalesce(left(e.description, 6000), '')::text AS ad_text
FROM job_lead l
LEFT JOIN job_lead_evidence e ON e.lead_id = l.id
WHERE l.closed_at IS NULL AND l.status <> 'ignored'
  AND NOT EXISTS (SELECT 1 FROM job_lead_match m WHERE m.lead_id = l.id AND m.candidate_id = @candidate_id AND m.ignored_at IS NOT NULL)
ORDER BY l.id DESC
LIMIT @row_limit;

-- name: InsertMatch :exec
INSERT INTO job_lead_match (tenant_id, run_id, lead_id, candidate_id, rank, relevance, why)
VALUES (app_current_tenant(), @run_id, @lead_id, @candidate_id, @rank, @relevance, @why);

-- A run's results, best first, with the caller's favourite mark on each lead.
-- Ignoring is for the candidate, not the run: a lead ignored for them in any
-- of their runs shows as ignored in each (later runs leave it out).
-- name: RunMatches :many
SELECT sqlc.embed(l), (f.lead_id IS NOT NULL)::boolean AS favorite, m.relevance, m.why, m.saved_at,
  EXISTS (SELECT 1 FROM job_lead_match o WHERE o.candidate_id = m.candidate_id AND o.lead_id = m.lead_id
    AND o.ignored_at IS NOT NULL)::boolean AS ignored
FROM job_lead_match m
JOIN job_lead l ON l.id = m.lead_id
LEFT JOIN job_lead_favorite f ON f.tenant_id = l.tenant_id AND f.lead_id = l.id AND f.user_id = app_current_user()
WHERE m.run_id = @run_id
ORDER BY m.rank;

-- Saves results for the run's candidate; returns those newly saved.
-- name: SaveMatches :many
UPDATE job_lead_match SET saved_at = now(), saved_by = app_current_user(), ignored_at = NULL
WHERE run_id = @run_id AND lead_id = ANY (@lead_ids::text[]) AND saved_at IS NULL
RETURNING lead_id;

-- A lead is saved for a candidate, or ignored for them, not both: saving or
-- ignoring it in one run takes the other back in all their runs.
-- name: UnignoreForCandidate :exec
UPDATE job_lead_match SET ignored_at = NULL
WHERE candidate_id = @candidate_id AND lead_id = ANY (@lead_ids::text[]) AND ignored_at IS NOT NULL;

-- Returns the leads no longer saved for the candidate (each once).
-- name: UnsaveForCandidate :many
WITH unsaved AS (
  UPDATE job_lead_match SET saved_at = NULL, saved_by = NULL
  WHERE candidate_id = @candidate_id AND lead_id = ANY (@lead_ids::text[]) AND saved_at IS NOT NULL
  RETURNING lead_id
)
SELECT DISTINCT lead_id FROM unsaved ORDER BY lead_id;

-- name: IgnoreMatches :many
UPDATE job_lead_match SET ignored_at = now()
WHERE run_id = @run_id AND lead_id = ANY (@lead_ids::text[]) AND ignored_at IS NULL
RETURNING lead_id;

-- Takes an ignore back for the run's candidate in all their runs (ignoring
-- is for the candidate), for leads among the run's results; returns those
-- no longer ignored (each once).
-- name: UnignoreMatches :many
WITH unignored AS (
  UPDATE job_lead_match o SET ignored_at = NULL
  WHERE o.candidate_id = @candidate_id AND o.ignored_at IS NOT NULL
    AND o.lead_id IN (SELECT r.lead_id FROM job_lead_match r WHERE r.run_id = @run_id AND r.lead_id = ANY (@lead_ids::text[]))
  RETURNING o.lead_id
)
SELECT DISTINCT lead_id FROM unignored ORDER BY lead_id;

-- The candidates leads were saved for (only those the caller may see:
-- row-level security), each once, the first saved first.
-- name: LeadsFoundFor :many
SELECT lead_id, candidate_id FROM job_lead_match
WHERE lead_id = ANY (@lead_ids::text[]) AND saved_at IS NOT NULL
GROUP BY lead_id, candidate_id
ORDER BY lead_id, min(saved_at);

-- Merging duplicate candidates: Lead finder runs and their results go to the
-- one kept, those the person merging may not see too (00266).
-- name: MoveCandidateLeadFinder :exec
SELECT app_move_candidate_lead_finder(@from_id::text, @to_id::text);
