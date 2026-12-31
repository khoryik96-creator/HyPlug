-- Queries owned by the jobs module. Run inside a tenant-scoped transaction:
-- row-level security limits every query to the current tenant, and the
-- salary table also to users with the salary permissions.

-- name: InsertJobOrder :one
INSERT INTO job_order (
  tenant_id, company_id, contact_id, title, status, location, country, work_type, work_arrangement,
  openings, description, intake_date, owner_id, created_by
) VALUES (
  app_current_tenant(), @company_id, sqlc.narg(contact_id), @title, @status, sqlc.narg(location), sqlc.narg(country),
  sqlc.narg(work_type), sqlc.narg(work_arrangement), @openings, sqlc.narg(description), @intake_date, sqlc.narg(owner_id), app_current_user()
)
RETURNING *;

-- name: GetJobOrder :one
SELECT * FROM job_order WHERE id = @id;

-- name: JobOrderExists :one
SELECT EXISTS (SELECT 1 FROM job_order WHERE id = @id);

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdateJobOrder :one
UPDATE job_order SET
  company_id = @company_id,
  contact_id = sqlc.narg(contact_id),
  title = @title,
  status = @status,
  location = sqlc.narg(location),
  country = sqlc.narg(country),
  work_type = sqlc.narg(work_type),
  work_arrangement = sqlc.narg(work_arrangement),
  openings = @openings,
  description = sqlc.narg(description),
  intake_date = @intake_date,
  version = version + 1,
  updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- Newest first, keyset pagination on id (IDs sort by creation time).
-- name: ListJobOrders :many
SELECT id, title, company_id, status, location, openings, owner_id, created_at, updated_at
FROM job_order
WHERE (sqlc.narg(cursor)::text IS NULL OR id < sqlc.narg(cursor)::text)
  AND (sqlc.narg(owner_id)::text IS NULL OR owner_id = sqlc.narg(owner_id)::text)
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
  AND (sqlc.narg(company_id)::text IS NULL OR company_id = sqlc.narg(company_id)::text)
  AND (sqlc.narg(contact_id)::text IS NULL OR contact_id = sqlc.narg(contact_id)::text)
  AND (sqlc.narg(query)::text IS NULL OR NOT EXISTS (
         -- every word in the title or location, or in the client's name (@company_hits: "n:companyId")
         SELECT 1 FROM app_search_words(sqlc.narg(query)::text) w
         WHERE NOT (strpos(search_text, w.word) > 0 OR (w.n::text || ':' || company_id) = ANY(coalesce(@company_hits::text[], ARRAY[]::text[])))))
ORDER BY id DESC
LIMIT @row_limit;

-- name: JobOrderTitles :many
SELECT id, title, company_id, contact_id, work_type, owner_id, created_at, status FROM job_order WHERE id = ANY(@ids::text[]);

-- Amounts are read as exact decimal text (numeric -> text), never floats;
-- an empty max_amount means a single figure.
-- name: GetJobSalary :one
SELECT version, min_amount::text AS min_amount, coalesce(max_amount::text, '')::text AS max_amount, currency, period, updated_at
FROM job_order_salary WHERE job_order_id = @job_order_id;

-- name: InsertJobSalary :one
INSERT INTO job_order_salary (job_order_id, tenant_id, min_amount, max_amount, currency, period, updated_by)
VALUES (
  @job_order_id, app_current_tenant(), sqlc.arg(min_amount)::text::numeric, sqlc.narg(max_amount)::text::numeric,
  @currency, @period, app_current_user()
)
ON CONFLICT (job_order_id) DO NOTHING
RETURNING version, min_amount::text AS min_amount, coalesce(max_amount::text, '')::text AS max_amount, currency, period, updated_at;

-- name: UpdateJobSalary :one
UPDATE job_order_salary SET
  min_amount = sqlc.arg(min_amount)::text::numeric,
  max_amount = sqlc.narg(max_amount)::text::numeric,
  currency = @currency,
  period = @period,
  version = version + 1,
  updated_by = app_current_user(),
  updated_at = now()
WHERE job_order_id = @job_order_id AND version = @expected_version
RETURNING version, min_amount::text AS min_amount, coalesce(max_amount::text, '')::text AS max_amount, currency, period, updated_at;

-- Clearing the budget: no row means no budget.
-- name: DeleteJobSalary :execrows
DELETE FROM job_order_salary WHERE job_order_id = @job_order_id AND version = @expected_version;

-- name: OpenJobOrders :many
SELECT id, title, company_id, created_at, owner_id FROM job_order
WHERE status = 'open' AND (cardinality(@owner_ids::text[]) = 0 OR owner_id = ANY(@owner_ids::text[]))
ORDER BY id DESC LIMIT @row_limit;

-- The jobs some people own, open or not (the dashboard's numbers for them):
-- all of them, as a part would give wrong numbers.
-- name: JobIDsOwnedBy :many
SELECT id FROM job_order WHERE owner_id = ANY(@owner_ids::text[]);

-- Job ads.
-- name: InsertJobAd :one
INSERT INTO job_ad (tenant_id, job_order_id, title, location, country, work_type, work_arrangement, salary_text, description, closes_on,
                    client_description, publish_blind, created_by)
VALUES (app_current_tenant(), @job_order_id, @title, sqlc.narg(location), sqlc.narg(country), sqlc.narg(work_type), sqlc.narg(work_arrangement),
        sqlc.narg(salary_text), sqlc.narg(description), sqlc.narg(closes_on), sqlc.narg(client_description), @publish_blind, app_current_user())
RETURNING *;

-- name: GetJobAd :one
SELECT * FROM job_ad WHERE id = @id;

-- name: ListJobAds :many
SELECT * FROM job_ad WHERE job_order_id = @job_order_id ORDER BY id DESC LIMIT 100;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdateJobAd :one
UPDATE job_ad SET
  title = @title,
  location = sqlc.narg(location),
  country = sqlc.narg(country),
  work_type = sqlc.narg(work_type),
  work_arrangement = sqlc.narg(work_arrangement),
  salary_text = sqlc.narg(salary_text),
  description = sqlc.narg(description),
  closes_on = sqlc.narg(closes_on),
  status = @status,
  published_at = sqlc.narg(published_at),
  -- Who published it: the person publishing now; kept while it stays published; none once taken down.
  published_by = CASE WHEN @status <> 'published' THEN NULL WHEN status = 'published' THEN published_by ELSE app_current_user() END,
  client_description = sqlc.narg(client_description),
  publish_blind = @publish_blind,
  blind_edited = @blind_edited,
  blind_title_edit = sqlc.narg(blind_title_edit),
  blind_description_edit = sqlc.narg(blind_description_edit),
  blind_source_hash = sqlc.narg(blind_source_hash),
  version = version + 1,
  updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- A job that is filled or closed takes its published ads down with it.
-- name: CloseJobAds :execrows
UPDATE job_ad SET status = 'closed', version = version + 1, updated_at = now()
WHERE job_order_id = @job_order_id AND status = 'published';

-- The careers page: published ads still open (no closing date, or not past
-- it on @today, the agency's date: not the database's, which is UTC). The ads
-- of a job in the Bin are left out: the database hides that job.
-- name: ListPublishedAds :many
SELECT a.* FROM job_ad a JOIN job_order j ON j.id = a.job_order_id
WHERE a.status = 'published' AND (a.closes_on IS NULL OR a.closes_on >= @today::date)
ORDER BY a.published_at DESC LIMIT 200;

-- name: GetPublishedAd :one
SELECT a.* FROM job_ad a JOIN job_order j ON j.id = a.job_order_id
WHERE a.id = @id AND a.status = 'published' AND (a.closes_on IS NULL OR a.closes_on >= @today::date);

-- name: SetJobOwner :execrows
UPDATE job_order SET owner_id = sqlc.narg(owner_id), version = version + 1, updated_at = now() WHERE id = @id;

-- Job descriptions uploaded to fill in an ad.
-- name: InsertJdFile :one
INSERT INTO job_description_file (id, tenant_id, job_id, file_name, content_type, size_bytes, storage_key, created_by, status, text, details)
VALUES (@id, app_current_tenant(), @job_id, @file_name, @content_type, @size_bytes, @storage_key, app_current_user(), @status, sqlc.narg(text), sqlc.narg(details))
RETURNING id, job_id, file_name, content_type, size_bytes, status, error, details, pdf_status, created_at;

-- name: NewJdFileID :one
SELECT new_id('jdf')::text;

-- name: JdPdfKey :one
-- A job description's live PDF copy (a late result keeps it).
SELECT pdf_key FROM job_description_file WHERE id = @id;

-- name: GetJdFile :one
SELECT id, job_id, file_name, content_type, size_bytes, status, error, details, pdf_status, created_at FROM job_description_file WHERE id = @id;

-- name: ListJobJdFiles :many
SELECT id, job_id, file_name, content_type, size_bytes, status, error, details, pdf_status, created_at FROM job_description_file
WHERE job_id = @job_id ORDER BY created_at DESC, id DESC LIMIT 50;

-- name: GetJdFileStorage :one
SELECT storage_key, file_name, content_type, pdf_status, pdf_key FROM job_description_file WHERE id = @id;

-- name: QueueJdPdf :exec
UPDATE job_description_file SET pdf_status = 'queued', pdf_key = NULL, pdf_error = NULL WHERE id = @id;

-- A copy for a file that has none (one uploaded before previews began); no row
-- when it has one, or one is being made (two asking at once queue it once).
-- name: QueueJdPdfIfNone :one
UPDATE job_description_file SET pdf_status = 'queued' WHERE id = @id AND pdf_status IS NULL RETURNING storage_key;

-- A copy arriving for a file deleted (or whose copy was asked again) meanwhile is dropped.
-- name: SaveJdPdf :one
UPDATE job_description_file SET pdf_status = @pdf_status, pdf_key = sqlc.narg(pdf_key), pdf_error = sqlc.narg(pdf_error)
WHERE id = @id AND pdf_status = 'queued'
RETURNING id;

-- name: DeleteJdFile :one
DELETE FROM job_description_file WHERE id = @id RETURNING job_id, file_name, storage_key, pdf_key;

-- A job description read on the Add job form stays with the job made from it.
-- name: LinkJdFileToJob :execrows
UPDATE job_description_file SET job_id = @job_id WHERE id = @id AND job_id IS NULL;

-- No row when the file is gone. Returns who uploaded it.
-- name: SaveJdRead :one
UPDATE job_description_file
SET status = @status, error = sqlc.narg(error), text = sqlc.narg(text), details = sqlc.narg(details), ai_tokens = @ai_tokens
WHERE id = @id
RETURNING created_by;

-- AI rewrites of an ad's blind version (CV Studio's way).
-- name: InsertBlindRewrite :one
INSERT INTO job_ad_blind_rewrite (tenant_id, ad_id, tone, strength, source_hash, publish, created_by)
VALUES (app_current_tenant(), @ad_id, @tone, @strength, @source_hash, @publish, app_current_user())
RETURNING *;

-- name: GetBlindRewrite :one
SELECT * FROM job_ad_blind_rewrite WHERE id = @id;

-- name: ListBlindRewrites :many
SELECT * FROM job_ad_blind_rewrite WHERE ad_id = @ad_id ORDER BY created_at DESC, id DESC LIMIT 5;

-- name: FinishBlindRewrite :one
UPDATE job_ad_blind_rewrite
   SET status = @status, error = sqlc.narg(error), warnings = @warnings, retried = @retried,
       publish = @publish, publish_problem = sqlc.narg(publish_problem),
       model = sqlc.narg(model), tokens = @tokens, finished_at = now()
 WHERE id = @id AND status = 'queued'
RETURNING *;

-- The AI's rewrite becomes the ad's blind version, as a person's edit would
-- (the ad's version moves on, so an open edit form sees the change).
-- name: SetAdBlindText :one
UPDATE job_ad SET
  blind_edited = true,
  blind_title_edit = @blind_title_edit,
  blind_description_edit = sqlc.narg(blind_description_edit),
  blind_source_hash = @blind_source_hash,
  version = version + 1,
  updated_at = now()
WHERE id = @id
RETURNING *;

-- Its blind version written, a draft goes on the careers page by itself,
-- published by whoever asked for it. None: put up, closed or set to show the
-- ad as written meanwhile, or put up and taken off again since it was asked for.
-- name: PublishBlindAd :execrows
UPDATE job_ad SET
  status = 'published', published_at = now(), published_by = @published_by::text, version = version + 1, updated_at = now()
WHERE id = @id AND status = 'draft' AND publish_blind AND (published_at IS NULL OR published_at < @asked_at::timestamptz);

-- A company's jobs, open or closed (its billing adds up their placements).
-- name: JobOrderIDsOfCompany :many
SELECT id FROM job_order WHERE company_id = @company_id;

-- name: JobOrderIDsOfCompanies :many
SELECT id, company_id FROM job_order WHERE company_id = ANY(@company_ids::text[]);

-- The Bin (bin module): a company's jobs go to the Bin with it, or move to another company.
-- name: BinJobs :exec
UPDATE job_order SET binned_at = now() WHERE id = ANY(@ids::text[]) AND binned_at IS NULL;

-- name: RestoreJobs :exec
UPDATE job_order SET binned_at = NULL WHERE id = ANY(@ids::text[]) AND binned_at IS NOT NULL;

-- name: BinnedJobs :many
SELECT id FROM job_order WHERE id = ANY(@ids::text[]) AND binned_at IS NOT NULL;

-- The JobAdder import asks which of its jobs are in the Bin (it puts
-- nothing on one): it sees binned jobs only for that.
-- name: ShowBinnedJobsForImport :exec
SELECT set_config('app.show_binned', 'on', true);

-- name: HideBinnedJobsAfterImport :exec
SELECT set_config('app.show_binned', '', true);

-- name: MoveJobsToCompany :execrows
UPDATE job_order SET company_id = @to_id, version = version + 1, updated_at = now()
WHERE company_id = @from_id AND binned_at IS NULL;

-- A contact deleted for good leaves the jobs it was the contact of.
-- name: ClearJobContacts :exec
UPDATE job_order SET contact_id = NULL WHERE contact_id = ANY(@contact_ids::text[]);

-- name: PurgeJobs :many
WITH files AS (DELETE FROM job_description_file
               WHERE job_id IN (SELECT id FROM job_order WHERE id = ANY(@ids::text[]) AND binned_at IS NOT NULL) RETURNING storage_key, pdf_key),
     gone AS (DELETE FROM job_order WHERE id = ANY(@ids::text[]) AND binned_at IS NOT NULL RETURNING id)
SELECT storage_key, pdf_key FROM files;

-- Merging duplicates: the duplicate company's or contact's jobs go to the one
-- kept. A change to the job like any other (its version moves on), so a later
-- JobAdder import leaves a job that came from there as it is now.
-- name: MoveCompanyJobs :execrows
UPDATE job_order SET company_id = @to_id, version = version + 1, updated_at = now() WHERE company_id = @from_id;

-- name: MoveContactJobs :execrows
UPDATE job_order SET contact_id = @to_id, version = version + 1, updated_at = now() WHERE contact_id = @from_id;

-- The jobs a recruiter owns (notifications: new applicants on them).
-- name: JobOrderIDsOwnedBy :many
SELECT id FROM job_order WHERE owner_id = @owner_id ORDER BY id DESC LIMIT 1000;

-- The salary budgets of some jobs (reports: the fee a placement would
-- bring); none without jobs.salary:read (row-level security).
-- name: JobSalaries :many
SELECT job_order_id, min_amount, max_amount, currency, period FROM job_order_salary
WHERE job_order_id = ANY(@ids::text[]);

-- The jobs the user made from a job description (the file it was made from:
-- the first kept with it) since then, newest first (the bell's notices).
-- name: MadeFromJdSince :many
SELECT j.id, j.title, j.created_at, f.file_name
  FROM job_order j
  JOIN LATERAL (SELECT file_name FROM job_description_file WHERE job_id = j.id ORDER BY created_at, id LIMIT 1) f ON true
 WHERE j.created_by = @user_id AND j.created_at >= @since
 ORDER BY j.created_at DESC, j.id DESC
 LIMIT 50;

-- A private link to a job's original JD or an ad's blind PDF (shared_files.go).
-- name: CreateSharedFile :one
INSERT INTO job_shared_file (tenant_id, jd_file_id, ad_id, token_hash, created_by, expires_at)
VALUES (app_current_tenant(), sqlc.narg(jd_file_id), sqlc.narg(ad_id), @token_hash, @created_by, @expires_at)
RETURNING id, expires_at;

-- Opens a link still valid, counting it and moving its end on (one in use
-- never ends): its JD or ad, while the job is not in the bin (job_order's
-- policy hides a binned job).
-- name: OpenSharedFile :one
UPDATE job_shared_file s SET opened = s.opened + 1, last_opened_at = now(), expires_at = greatest(s.expires_at, @open_until::timestamptz)
WHERE s.token_hash = @token_hash AND s.expires_at > now()
  AND EXISTS (
    SELECT 1 FROM job_order j
    LEFT JOIN job_description_file f ON f.id = s.jd_file_id
    LEFT JOIN job_ad a ON a.id = s.ad_id
    WHERE j.id = coalesce(f.job_id, a.job_order_id)
  )
RETURNING s.id, s.jd_file_id, s.ad_id, s.expires_at;

-- name: JdFileJob :one
SELECT job_id, file_name FROM job_description_file WHERE id = @id;

-- The AI's blind rewrites the user asked for that finished since then
-- (done, or why not), with their ad (notifications: the blind ad is ready).
-- name: BlindRewritesFinishedFor :many
SELECT r.id, r.ad_id, a.job_order_id, a.title, r.status, r.error, r.finished_at::timestamptz AS finished_at,
  (r.publish AND a.status = 'published' AND a.publish_blind)::boolean AS published, r.publish_problem,
  a.status AS ad_status, a.closes_on, (a.description IS NOT NULL)::boolean AS has_text, a.updated_at, j.status AS job_status
FROM job_ad_blind_rewrite r JOIN job_ad a ON a.id = r.ad_id JOIN job_order j ON j.id = a.job_order_id
WHERE r.created_by = @user_id AND r.status IN ('done', 'failed') AND r.finished_at > @since::timestamptz
ORDER BY r.finished_at DESC LIMIT 50;

-- Ads published since then that the user published, or on jobs the user
-- owns (notifications: the ad is on the careers page).
-- name: AdsPublishedFor :many
SELECT a.id, a.job_order_id, a.title, a.publish_blind, a.published_by, a.published_at::timestamptz AS published_at
FROM job_ad a JOIN job_order j ON j.id = a.job_order_id
WHERE a.status = 'published' AND a.published_at > @since::timestamptz
  AND (a.published_by = @user_id::text OR j.owner_id = @user_id::text)
ORDER BY a.published_at DESC LIMIT 50;

-- Imported from JobAdder (1.196.0): a job as JobAdder had it, its status
-- there kept as written (status is HyPlug's reading of it). No owner: its
-- JobAdder users are not HyPlug's.
-- name: InsertImportedJob :one
INSERT INTO job_order (tenant_id, company_id, contact_id, title, status, location, description, intake_date,
  imported_from, source_status, created_by, created_at)
VALUES (app_current_tenant(), @company_id, sqlc.narg(contact_id), @title, @status, sqlc.narg(location), sqlc.narg(description),
  @intake_date, 'jobadder', sqlc.narg(source_status), app_current_user(), coalesce(sqlc.narg(created_at)::timestamptz, now()))
RETURNING id, version;

-- A newer extraction of an imported job, unless someone changed the job
-- since the import left it (its version moved on).
-- name: UpdateImportedJob :one
UPDATE job_order SET company_id = @company_id, contact_id = sqlc.narg(contact_id), title = @title, status = @status,
  location = sqlc.narg(location), description = sqlc.narg(description), source_status = sqlc.narg(source_status),
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version AND imported_from IS NOT NULL
RETURNING version;

-- Every job, newest first, for Bola's client history (1.216.0): what the
-- agency worked on for each client, open or not. By when it opened, not its
-- id: a job brought in from an archive (JobAdder) keeps its own date.
-- name: JobHistory :many
SELECT id, title, company_id, status, openings, created_at FROM job_order ORDER BY created_at DESC, id DESC LIMIT @row_limit;

-- The companies with an open or on-hold job (ids only; no one is signed in):
-- the worker's upkeep queues each one's check for new possible candidates.
-- name: WatchedTenants :many
SELECT tenant_id::text FROM job_order_watched_tenants() AS tenant_id;

-- The open and on-hold jobs, with their owners (all: owners empty), the
-- most recently changed first: whose possible candidates Bola watches.
-- name: WatchedJobOrders :many
SELECT id, owner_id, status FROM job_order
WHERE status IN ('open', 'on_hold') AND (cardinality(@owner_ids::text[]) = 0 OR owner_id = ANY(@owner_ids::text[]))
ORDER BY updated_at DESC, id DESC LIMIT @row_limit;

-- The jobs some companies have open or on hold (an ad of theirs may be for one of them), the most recently changed first.
-- name: OpenJobsOfCompanies :many
SELECT id, title, company_id FROM job_order
WHERE company_id = ANY(@company_ids::text[]) AND status IN ('open', 'on_hold')
ORDER BY updated_at DESC, id DESC;

-- The calls a job uses as its brief (1.308.0), those the reader may see, in
-- the order they were chosen.
-- name: JobBriefNotes :many
SELECT note_id FROM job_brief WHERE job_id = @job_id ORDER BY added_at, note_id;

-- A job while its brief is being changed: one change after another, so it
-- never has more calls than it may.
-- name: LockJobOrder :one
SELECT * FROM job_order WHERE id = @id FOR NO KEY UPDATE;

-- name: AddJobBrief :execrows
INSERT INTO job_brief (tenant_id, job_id, note_id, added_by) VALUES (app_current_tenant(), @job_id, @note_id, app_current_user())
ON CONFLICT (job_id, note_id) DO NOTHING;

-- name: RemoveJobBrief :execrows
DELETE FROM job_brief WHERE job_id = @job_id AND note_id = @note_id;

-- A call no longer a job brief is off every job that used it.
-- name: ForgetJobBrief :many
DELETE FROM job_brief WHERE note_id = @note_id RETURNING job_id;

-- The jobs that are open or on hold, with their company (the lists' filters, 1.288.0).
-- name: LiveJobs :many
SELECT id, company_id FROM job_order WHERE status IN ('open', 'on_hold');
