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
INSERT INTO job_lead (tenant_id, source_id, source_kind, external_id, company_name, company_id, title, location, url, url_key, origin, posted_at, notes, created_by, company_page)
VALUES (app_current_tenant(), sqlc.narg(source_id), sqlc.narg(source_kind), sqlc.narg(external_id), @company_name, sqlc.narg(company_id),
        @title, sqlc.narg(location), sqlc.narg(url), sqlc.narg(url_key), @origin, sqlc.narg(posted_at), sqlc.narg(notes), app_current_user(), sqlc.narg(company_page))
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
  -- The site an ad is on, by its address (as Portal reads it): LinkedIn, or JobStreet by SEEK (and SEEK's own).
  AND (sqlc.narg(site)::text IS NULL
    OR (sqlc.narg(site) = 'linkedin' AND l.url ~* '^https?://([a-z0-9-]+\.)*linkedin\.com/')
    OR (sqlc.narg(site) = 'jobstreet' AND l.url ~* '^https?://([a-z0-9-]+\.)*(jobstreet|jobsdb|seek)\.[a-z.]+/'))
  AND (sqlc.narg(open)::boolean IS NULL OR (l.closed_at IS NULL) = sqlc.narg(open))
  -- Words typed: in the company, the job title or the place, any case, part of a word ("%" and "_" are plain letters).
  AND (sqlc.narg(q)::text IS NULL OR concat_ws(' ', l.company_name, l.title, l.location)
    ILIKE '%' || replace(replace(replace(sqlc.narg(q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  AND (NOT @favorites::boolean OR f.lead_id IS NOT NULL)
  -- Found for a candidate: the match's row-level security hides candidates
  -- the caller may not see, so then nothing is listed.
  AND (sqlc.narg(candidate_id)::text IS NULL OR EXISTS (SELECT 1 FROM job_lead_match m
    WHERE m.lead_id = l.id AND m.candidate_id = sqlc.narg(candidate_id) AND m.saved_at IS NOT NULL))
  -- One lead per open job (1.170.0): an open lead with an older open copy (the same job_key) is listed with it, not
  -- on its own; only when the list is not of one site, folder, source or candidate (where the copy may be the one wanted).
  AND (NOT @one_per_job::boolean OR l.job_key IS NULL OR l.closed_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM job_lead o
    WHERE o.tenant_id = l.tenant_id AND o.job_key = l.job_key AND o.closed_at IS NULL AND o.id < l.id))
  -- A folder's leads (1.167.0): their ids, from the folders module.
  AND (sqlc.narg(in_ids)::text[] IS NULL OR l.id = ANY (sqlc.narg(in_ids)::text[]))
  AND (sqlc.narg(cursor)::text IS NULL OR l.id < sqlc.narg(cursor))
ORDER BY l.id DESC
LIMIT @row_limit;

-- The leads of these ids that exist (for a folder: only leads go in).
-- name: LeadIDsIn :many
SELECT id FROM job_lead WHERE id = ANY (@ids::text[]);

-- name: LeadNames :many
SELECT id, title, company_name FROM job_lead WHERE id = ANY (@ids::text[]);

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
  company_page = coalesce(company_page, sqlc.narg(company_page)),
  version = version + CASE WHEN (location IS NULL AND sqlc.narg(location)::text IS NOT NULL)
    OR (posted_at IS NULL AND sqlc.narg(posted_at)::timestamptz IS NOT NULL)
    OR (company_page IS NULL AND sqlc.narg(company_page)::text IS NOT NULL) THEN 1 ELSE 0 END,
  updated_at = CASE WHEN (location IS NULL AND sqlc.narg(location)::text IS NOT NULL)
    OR (posted_at IS NULL AND sqlc.narg(posted_at)::timestamptz IS NOT NULL)
    OR (company_page IS NULL AND sqlc.narg(company_page)::text IS NOT NULL) THEN now() ELSE updated_at END
WHERE id = @id
RETURNING *;

-- Marked contacted (1.180.0): when, and the follow-ups sent since start
-- again. Who marks it contacted or following up follows it up, as does
-- whoever edits one being followed up by nobody (1.196.4).
-- name: UpdateLead :one
UPDATE job_lead SET status = @status, notes = sqlc.narg(notes), company_id = sqlc.narg(company_id), follow_up_on = sqlc.narg(follow_up_on),
  contacted_at = CASE WHEN @status = 'contacted' AND status <> 'contacted' THEN now() ELSE contacted_at END,
  nudges = CASE WHEN @status = 'contacted' AND status <> 'contacted' THEN 0 ELSE nudges END,
  followed_by = CASE WHEN @status IN ('contacted', 'follow_up') AND (status <> @status OR followed_by IS NULL)
    THEN app_current_user() ELSE followed_by END,
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- A lead a job is being made from (1.188.0), held until the job's transaction
-- ends: two jobs made from it at once take turns, and the second finds the first.
-- name: GetLeadForJob :one
SELECT * FROM job_lead WHERE id = @id FOR UPDATE;

-- A job made from the lead (1.188.0): linked, and the lead became a client.
-- name: SetLeadJob :one
UPDATE job_lead SET job_id = @job_id, status = 'client', version = version + 1, updated_at = now()
WHERE id = @id
RETURNING *;

-- Merging duplicate companies: leads and lead sources linked to the duplicate go to the one kept.
-- name: MoveCompanyLeads :exec
UPDATE job_lead SET company_id = @to_id WHERE company_id = @from_id;

-- name: MoveCompanyLeadSources :exec
UPDATE lead_source SET company_id = @to_id WHERE company_id = @from_id;

-- Lead finder (see 00266_lead_finder.sql).

-- The run the caller has going (queued or running), if any.
-- name: GoingRun :one
SELECT id FROM lead_run WHERE created_by = app_current_user() AND status IN ('queued', 'running') LIMIT 1;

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

-- A run starts searching: queued -> running (a retried job finds it running).
-- name: StartRun :one
UPDATE lead_run SET status = 'running' WHERE id = @id AND status IN ('queued', 'running')
RETURNING *;

-- Only a run still going is finished (a run failed meanwhile stays failed).
-- name: FinishRun :execrows
UPDATE lead_run SET status = 'done', role = sqlc.narg(role), titles = @titles, warning = sqlc.narg(warning),
  looked = @looked, found = @found, provider = sqlc.narg(provider), search_calls = @search_calls, warnings = @warnings,
  finished_at = now()
WHERE id = @id AND status IN ('queued', 'running');

-- name: FailRun :exec
UPDATE lead_run SET status = 'failed', error = @error, finished_at = now()
WHERE id = @id AND status IN ('queued', 'running');

-- A retried run starts its results again.
-- name: ClearRunResults :exec
DELETE FROM job_lead_match WHERE run_id = @run_id AND saved_at IS NULL AND ignored_at IS NULL;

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

-- Internet search (00274).

-- name: GetSearchSetting :one
SELECT * FROM lead_search_setting;

-- name: SaveSearchSetting :one
INSERT INTO lead_search_setting (tenant_id, provider, monthly_cap, updated_by)
VALUES (app_current_tenant(), @provider, @monthly_cap, app_current_user())
ON CONFLICT (tenant_id) DO UPDATE SET provider = excluded.provider, monthly_cap = excluded.monthly_cap,
  updated_by = excluded.updated_by, updated_at = now()
RETURNING *;

-- name: SetSearchProvider :exec
UPDATE lead_search_setting SET provider = @provider, updated_by = app_current_user(), updated_at = now();

-- name: SearchKeys :many
SELECT provider, key_hint, updated_at FROM lead_search_key ORDER BY provider;

-- name: GetSearchKey :one
SELECT * FROM lead_search_key WHERE provider = @provider;

-- name: SaveSearchKey :exec
INSERT INTO lead_search_key (tenant_id, provider, sealed_key, key_hint, updated_by)
VALUES (app_current_tenant(), @provider, @sealed_key, @key_hint, app_current_user())
ON CONFLICT (tenant_id, provider) DO UPDATE SET sealed_key = excluded.sealed_key, key_hint = excluded.key_hint,
  updated_by = excluded.updated_by, updated_at = now();

-- name: DeleteSearchKey :execrows
DELETE FROM lead_search_key WHERE provider = @provider;

-- name: SearchesUsed :one
SELECT coalesce((SELECT used FROM lead_search_usage WHERE month = @month), 0)::integer AS used;

-- One internet search counted, only while under the cap (no row: the cap is
-- reached, and the search is not made). Its own short transaction.
-- name: UseSearch :one
INSERT INTO lead_search_usage AS u (tenant_id, month, used) VALUES (app_current_tenant(), @month, 1)
ON CONFLICT (tenant_id, month) DO UPDATE SET used = u.used + 1 WHERE u.used < @cap::integer
RETURNING used;

-- The search the caller has going, if any.
-- name: GoingSearch :one
SELECT id FROM lead_search WHERE created_by = app_current_user() AND status IN ('queued', 'running') LIMIT 1;

-- Searches are kept a month (the leads saved from them stay).
-- name: DeleteOldSearches :exec
DELETE FROM lead_search WHERE created_at < now() - interval '30 days';

-- name: InsertSearch :one
INSERT INTO lead_search (tenant_id, query, region, created_by)
VALUES (app_current_tenant(), @query, sqlc.narg(region), app_current_user())
RETURNING *;

-- name: GetSearch :one
SELECT * FROM lead_search WHERE id = @id;

-- name: StartSearch :one
UPDATE lead_search SET status = 'running' WHERE id = @id AND status IN ('queued', 'running')
RETURNING *;

-- name: FinishSearch :execrows
UPDATE lead_search SET status = @status, provider = sqlc.narg(provider), warnings = @warnings, error = sqlc.narg(error),
  search_calls = @search_calls, found = @found, finished_at = now()
WHERE id = @id AND status IN ('queued', 'running');

-- name: ClearWebResults :exec
DELETE FROM lead_web_result WHERE (run_id = sqlc.narg(run_id) OR search_id = sqlc.narg(search_id)) AND saved_at IS NULL;

-- name: InsertWebResult :exec
INSERT INTO lead_web_result (tenant_id, run_id, search_id, rank, url, url_key, title, company_name, location, snippet, posted_at,
  relevance, why, lead_id, already_lead)
VALUES (app_current_tenant(), sqlc.narg(run_id), sqlc.narg(search_id), @rank, @url, @url_key, @title, @company_name,
  sqlc.narg(location), sqlc.narg(snippet), sqlc.narg(posted_at), @relevance, @why, sqlc.narg(lead_id), @already_lead);

-- A result not saved yet is a lead already when its ad, or the same company's
-- same job, is one now (saved from another result, or by hand, since the search).
-- name: WebResults :many
SELECT sqlc.embed(r), lk.id AS like_lead_id
FROM lead_web_result r
LEFT JOIN job_lead lk ON r.saved_at IS NULL AND lk.id = (SELECT l.id FROM job_lead l
  WHERE l.url_key = r.url_key OR (r.company_name <> 'Company not named'
    AND app_normalize_text(l.company_name) = app_normalize_text(r.company_name) AND app_normalize_text(l.title) = app_normalize_text(r.title))
  ORDER BY (l.url_key IS NOT DISTINCT FROM r.url_key) DESC, l.id
  LIMIT 1)
WHERE (r.run_id = sqlc.narg(run_id) OR r.search_id = sqlc.narg(search_id))
ORDER BY r.rank;

-- name: WebResultsByID :many
SELECT * FROM lead_web_result
WHERE id = ANY (@ids::text[]) AND (run_id = sqlc.narg(run_id) OR search_id = sqlc.narg(search_id))
ORDER BY rank
FOR UPDATE;

-- name: SaveWebResult :exec
UPDATE lead_web_result SET lead_id = @lead_id, saved_at = now(), saved_by = app_current_user()
WHERE id = @id AND saved_at IS NULL;

-- The lead an internet result is already: the same ad (its key), or the
-- same company and job title (any case, accents and spaces).
-- name: LeadLike :one
SELECT id FROM job_lead
WHERE url_key = @url_key
   OR (app_normalize_text(company_name) = app_normalize_text(@company::text) AND app_normalize_text(title) = app_normalize_text(@title::text))
ORDER BY (url_key IS NOT DISTINCT FROM @url_key) DESC, id
LIMIT 1;

-- A lead saved from an internet result (origin web); no row: its ad is a lead already.
-- name: InsertWebLead :one
INSERT INTO job_lead (tenant_id, company_name, title, location, url, url_key, origin, posted_at, created_by)
VALUES (app_current_tenant(), @company_name, @title, sqlc.narg(location), @url, @url_key, 'web', sqlc.narg(posted_at), app_current_user())
ON CONFLICT (tenant_id, url_key) WHERE url_key IS NOT NULL DO NOTHING
RETURNING id;

-- A run's result saved for its candidate (a lead found on the internet).
-- name: InsertSavedMatch :execrows
INSERT INTO job_lead_match (tenant_id, run_id, lead_id, candidate_id, rank, relevance, why, saved_at, saved_by)
VALUES (app_current_tenant(), @run_id, @lead_id, @candidate_id, @rank, @relevance, @why, now(), app_current_user())
ON CONFLICT (run_id, lead_id) DO UPDATE SET saved_at = coalesce(job_lead_match.saved_at, now()),
  saved_by = coalesce(job_lead_match.saved_by, excluded.saved_by), ignored_at = NULL
WHERE job_lead_match.saved_at IS NULL;

-- AI-suggested titles for Lead finder (00274).

-- name: DeleteOldTitleSuggestions :exec
DELETE FROM lead_title_suggestion WHERE created_at < now() - interval '7 days';

-- name: InsertTitleSuggestion :one
INSERT INTO lead_title_suggestion (tenant_id, candidate_id, document_id, created_by)
VALUES (app_current_tenant(), @candidate_id, @document_id, app_current_user())
RETURNING *;

-- name: GetTitleSuggestion :one
SELECT * FROM lead_title_suggestion WHERE id = @id;

-- name: FinishTitleSuggestion :execrows
UPDATE lead_title_suggestion SET status = @status, titles = @titles, keywords = @keywords, error = sqlc.narg(error),
  model = sqlc.narg(model), finished_at = now()
WHERE id = @id AND status = 'asking';

-- One person's internet search or Lead finder run at a time: taken before
-- looking for one going, until the transaction ends (two requests at once
-- would each see none going, the run's and the search's indexes being apart).
-- name: LockGoing :exec
SELECT pg_advisory_xact_lock(hashtext('lead_going:' || app_current_tenant() || ':' || app_current_user()));

-- Leads › Clients (1.168.0): the companies the caller follows, the newest first.
-- name: ListLeadFollows :many
SELECT * FROM lead_follow WHERE user_id = app_current_user() ORDER BY created_at DESC, company_id;

-- Following again changes nothing.
-- name: FollowLeadCompany :one
INSERT INTO lead_follow (tenant_id, user_id, company_id)
VALUES (app_current_tenant(), app_current_user(), @company_id)
ON CONFLICT (tenant_id, user_id, company_id) DO UPDATE SET company_id = EXCLUDED.company_id
RETURNING *, (xmax = 0)::boolean AS created;

-- name: UnfollowLeadCompany :execrows
DELETE FROM lead_follow WHERE user_id = app_current_user() AND company_id = @company_id;

-- name: LeadFollowPulled :one
UPDATE lead_follow SET last_pulled_at = now(), linkedin_company_id = coalesce(sqlc.narg(linkedin_company_id), linkedin_company_id)
WHERE user_id = app_current_user() AND company_id = @company_id
RETURNING *;

-- Leads › Job leads' signals (1.170.0), for these leads: days open (an open
-- ad, from its posting or first sighting), posted again (an earlier ad of the
-- same job closed before this one came), how many jobs its company has open
-- (one per job however many copies), and its open copies on other sites.
-- name: LeadSignals :many
SELECT l.id,
  -- -1 once closed (sqlc reads the column as never null).
  -- Days counted in the time zone of the server (1.180.1: the date of the database is in UTC).
  coalesce(CASE WHEN l.closed_at IS NULL THEN sqlc.arg(today)::date - (coalesce(l.posted_at, l.first_seen_at) AT TIME ZONE sqlc.arg(zone)::text)::date END, -1)::int AS open_days,
  (l.job_key IS NOT NULL AND EXISTS (SELECT 1 FROM job_lead o WHERE o.tenant_id = l.tenant_id AND o.job_key = l.job_key
    AND o.id <> l.id AND o.closed_at IS NOT NULL AND o.closed_at <= coalesce(l.posted_at, l.first_seen_at)))::boolean AS reposted,
  (CASE WHEN l.company_key IS NULL THEN 1 ELSE (SELECT count(DISTINCT coalesce(o.job_key, o.id)) FROM job_lead o
    WHERE o.tenant_id = l.tenant_id AND o.company_key = l.company_key AND o.closed_at IS NULL) END)::int AS roles,
  coalesce((SELECT jsonb_agg(jsonb_build_object('leadId', o.id, 'url', o.url) ORDER BY o.id) FROM job_lead o
    WHERE o.tenant_id = l.tenant_id AND o.job_key = l.job_key AND o.id <> l.id AND o.closed_at IS NULL AND o.url IS NOT NULL), '[]')::jsonb AS copies
FROM job_lead l
WHERE l.id = ANY (@ids::text[]);

-- A merge of duplicate companies (1.170.2): whoever followed both keeps one follow, of the company kept.
-- name: DropMergedFollows :exec
DELETE FROM lead_follow d WHERE d.company_id = @from_id
  AND EXISTS (SELECT 1 FROM lead_follow k WHERE k.tenant_id = d.tenant_id AND k.user_id = d.user_id AND k.company_id = @to_id);

-- name: MoveCompanyFollows :exec
UPDATE lead_follow SET company_id = @to_id WHERE company_id = @from_id;

-- A job lead deleted for good (1.181.0): its ad text, matches, candidates and favourites go with it.
-- name: DeleteLead :execrows
DELETE FROM job_lead WHERE id = @id;

-- The same job's other open ads (its copies on other sites), as Job leads lists one per job.
-- name: OpenLeadCopies :many
SELECT id, created_by FROM job_lead WHERE job_key = @job_key AND id <> @id AND closed_at IS NULL ORDER BY id;

-- How many jobs each of these companies advertises now, linked to it or under its name (1.286.0): a job on several
-- sites counts once, one set aside does not.
-- name: OpenAdsOfCompanies :many
WITH asked AS (
  SELECT unnest(@company_ids::text[]) AS company_id, unnest(@names::text[]) AS name
), keyed AS MATERIALIZED (
  SELECT company_id, lead_company_key(name) AS key FROM asked
), ads AS (
  SELECT k.company_id, l.id, l.job_key FROM keyed k JOIN job_lead l ON l.company_id = k.company_id
    WHERE l.closed_at IS NULL AND l.status <> 'ignored'
  UNION
  SELECT k.company_id, l.id, l.job_key FROM keyed k JOIN job_lead l ON l.company_key = k.key AND l.company_id IS NULL
    WHERE l.closed_at IS NULL AND l.status <> 'ignored'
)
SELECT company_id::text AS company_id, count(DISTINCT coalesce(job_key, id))::int AS ads FROM ads GROUP BY company_id;
