-- Changing the Waiting list (00348): a waiting record's edits, and leaving
-- records out of Make live or putting them back. Run inside a tenant-scoped
-- transaction that holds LockJobadderWaitingChanges, then LockJobadderWaiting
-- (and has found no run queued or running). A record waits when it is held
-- (or a contact an earlier triage kept back) and is not left out
-- (set_aside_at).
--
-- (... IN (SELECT ...)) IS TRUE: looked up in a list hashed once. Without IS
-- TRUE it becomes a join planned for a handful of records: 5,000 companies
-- took 20 seconds.

-- One change at a time for the company, and none while a run is being
-- queued (StartRun takes it too): waits for the one before to commit, so a
-- run queued meanwhile is seen, and never finds the lock below taken.
-- name: LockJobadderWaitingChanges :exec
SELECT pg_advisory_xact_lock(hashtextextended('hp.jobadder-waiting:' || app_current_tenant(), 0));

-- The import's own lock, shared: true while no import, sorting or release
-- writes, and none starts before this transaction ends.
-- name: LockJobadderWaiting :one
SELECT pg_try_advisory_xact_lock_shared(hashtextextended('hp.jobadder-import:' || app_current_tenant(), 0))::boolean;

-- The records of a kind that match the list's search and bucket, waiting or
-- left out: ListJobadderWaiting's own conditions, without its page (the
-- number it showed is compared, so a condition changed only there refuses).
-- name: MatchJobadderWaiting :many
SELECT r.id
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
      LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w)));

-- Of these ids, those of the kind that are waiting (or left out).
-- name: JobadderWaitingOf :many
SELECT r.id FROM jobadder_record r
WHERE r.id = ANY(@ids::text[]) AND r.entity = @entity
  AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
  AND (r.set_aside_at IS NOT NULL) = @set_aside::boolean;

-- A leave-out's id (Undo puts back all it took).
-- name: NewJobadderLeaveOutID :one
SELECT new_id('jlo')::text;

-- A company's or contact's archive record by its own id, any state, as
-- edited (what a waiting record is put on).
-- name: JobadderRecordChosen :one
SELECT r.jobadder_id, coalesce(r.edited_record, r.record)::text AS record, r.target_id,
       (r.left_out IS NOT NULL AND r.left_out IN ('held', 'triaged') AND r.set_aside_at IS NULL)::boolean AS waits
FROM jobadder_record r WHERE r.id = @id AND r.entity = @entity;

-- Whether the archive has the record at all (one that is not waiting any
-- more is refused as that, not as unknown).
-- name: JobadderRecordKept :one
SELECT EXISTS (SELECT 1 FROM jobadder_record WHERE id = @id)::boolean;

-- Fewer rows than ids: some changed in between (the caller refuses).
-- name: SetJobadderAside :execrows
UPDATE jobadder_record SET set_aside_at = now(), set_aside_by = @set_by::text, set_aside_change = @change_id::text
WHERE id = ANY(@ids::text[]) AND set_aside_at IS NULL AND left_out IN ('held', 'triaged');

-- name: PutJobadderBack :execrows
UPDATE jobadder_record SET set_aside_at = NULL, set_aside_by = NULL, set_aside_change = NULL
WHERE id = ANY(@ids::text[]) AND set_aside_at IS NOT NULL;

-- What one leave-out took, back again (those not put back since).
-- name: UndoJobadderAside :many
WITH back AS (
  UPDATE jobadder_record SET set_aside_at = NULL, set_aside_by = NULL, set_aside_change = NULL
  WHERE set_aside_change = @change_id::text RETURNING entity
)
SELECT entity, count(*)::int AS n FROM back GROUP BY entity;

-- What stays in the archive with these companies and jobs (company_ids,
-- job_ids) when they are left out: the companies' waiting contacts (also by
-- bucket, as sorted now) and jobs (also those of a company JobAdder gives no
-- record of, with a name of one of these, as edited or as JobAdder sent it:
-- never made by its name), the waiting placements of all those jobs, and
-- their invoices. Each such record is read once (said) and as json, not
-- jsonb: 10,000 of them take a fraction of a second.
-- name: JobadderStayingWith :one
WITH waiting AS MATERIALIZED (
  SELECT r.id, r.entity, r.jobadder_id, r.company_ref, r.job_ref FROM jobadder_record r
  WHERE r.entity <> 'companies' AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
    AND r.set_aside_at IS NULL
), chosen AS MATERIALIZED (
  SELECT jobadder_id, list_name FROM jobadder_record WHERE entity = 'companies' AND id = ANY(@company_ids::text[])
), names AS MATERIALIZED (
  SELECT c.list_name AS name FROM chosen c
  UNION
  SELECT app_normalize_text(CASE WHEN pg_input_is_valid(r.record, 'json') THEN r.record::json ->> 'name' END) FROM jobadder_record r
  WHERE r.entity = 'companies' AND r.id = ANY(@company_ids::text[]) AND r.edited_record IS NOT NULL
), unknown AS MATERIALIZED (
  SELECT w.id, w.company_ref FROM waiting w
  WHERE EXISTS (SELECT 1 FROM names)
    AND w.entity <> 'placements' AND w.company_ref IS NOT NULL AND w.company_ref NOT LIKE 'comp\_%'
    AND (w.company_ref IN (SELECT c.jobadder_id FROM jobadder_record c WHERE c.entity = 'companies')) IS NOT TRUE
), named AS MATERIALIZED (
  SELECT DISTINCT n.company_ref AS jobadder_id FROM (
    SELECT DISTINCT u.company_ref, CASE WHEN pg_input_is_valid(t.said, 'json') THEN t.said::json -> 'company' ->> 'name' END AS name
    FROM unknown u JOIN jobadder_record r ON r.id = u.id,
         LATERAL (SELECT coalesce(r.edited_record, r.record) || '' AS said OFFSET 0) t
  ) n WHERE (app_normalize_text(n.name) IN (SELECT m.name FROM names m WHERE m.name <> '')) IS TRUE
), gone AS MATERIALIZED (
  SELECT jobadder_id FROM chosen UNION SELECT jobadder_id FROM named
), people AS MATERIALIZED (
  SELECT w.id FROM waiting w WHERE w.entity = 'contacts' AND (w.company_ref IN (SELECT jobadder_id FROM gone)) IS TRUE
), buckets AS MATERIALIZED (
  SELECT h.bucket, count(*)::int AS n FROM people w
  JOIN jobadder_record r ON r.id = w.id
  JOIN jobadder_contact_health h ON h.record_id = w.id AND h.record_sha256 = coalesce(r.scored_as, r.record_sha256)
  GROUP BY h.bucket
), stay AS MATERIALIZED (
  SELECT w.jobadder_id FROM waiting w WHERE w.entity = 'jobs' AND (w.company_ref IN (SELECT jobadder_id FROM gone)) IS TRUE
), jobless AS MATERIALIZED (
  SELECT jobadder_id FROM stay
  UNION
  SELECT jobadder_id FROM jobadder_record WHERE entity = 'jobs' AND id = ANY(@job_ids::text[])
)
SELECT (SELECT count(*) FROM people)::int AS contacts,
       coalesce((SELECT b.n FROM buckets b WHERE b.bucket = 'keep'), 0)::int AS keep,
       coalesce((SELECT b.n FROM buckets b WHERE b.bucket = 'check'), 0)::int AS check_first,
       coalesce((SELECT b.n FROM buckets b WHERE b.bucket = 'moved'), 0)::int AS moved,
       coalesce((SELECT b.n FROM buckets b WHERE b.bucket = 'dead'), 0)::int AS dead,
       (SELECT count(*) FROM stay)::int AS jobs,
       (SELECT count(*) FROM waiting w WHERE w.entity = 'placements' AND (w.job_ref IN (SELECT jobadder_id FROM jobless)) IS TRUE)::int AS placements,
       (SELECT count(*) FROM jobadder_invoice i WHERE i.job_order_id IS NULL AND (i.job_jobadder_id IN (SELECT jobadder_id FROM jobless)) IS TRUE)::int AS invoices;

-- What goes live when these waiting records are made live by themselves:
-- they, and what they hang off that waits too (a placement's job, a job's
-- contact, a contact's or job's company). with_all: also all that waits with
-- the companies and jobs chosen (their contacts, jobs and placements). A
-- contact sorted as moved or dead comes only when chosen themselves. stays:
-- it would stay in the archive, as its company or job is left out.
-- name: JobadderMakeLiveWith :many
WITH waiting AS MATERIALIZED (
  SELECT r.id, r.entity, r.jobadder_id, r.company_ref, r.job_ref FROM jobadder_record r
  WHERE (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged')) AND r.set_aside_at IS NULL
), gone AS MATERIALIZED (
  SELECT h.record_id AS id FROM jobadder_contact_health h JOIN jobadder_record r ON r.id = h.record_id
  WHERE h.record_sha256 = coalesce(r.scored_as, r.record_sha256) AND h.bucket IN ('moved', 'dead')
), picked AS MATERIALIZED (
  SELECT w.* FROM waiting w WHERE w.id = ANY(@ids::text[])
), of AS MATERIALIZED (
  SELECT p.jobadder_id FROM picked p WHERE @with_all::boolean AND p.entity = 'companies'
), all_jobs AS MATERIALIZED (
  SELECT w.* FROM waiting w WHERE w.entity = 'jobs' AND w.company_ref IN (SELECT o.jobadder_id FROM of o)
), all_contacts AS MATERIALIZED (
  SELECT w.* FROM waiting w WHERE w.entity = 'contacts' AND w.company_ref IN (SELECT o.jobadder_id FROM of o)
    AND NOT EXISTS (SELECT 1 FROM gone g WHERE g.id = w.id)
), all_placements AS MATERIALIZED (
  SELECT w.* FROM waiting w WHERE w.entity = 'placements' AND (w.company_ref IN (SELECT o.jobadder_id FROM of o)
    OR w.job_ref IN (SELECT p.jobadder_id FROM picked p WHERE @with_all::boolean AND p.entity = 'jobs' UNION SELECT j.jobadder_id FROM all_jobs j))
), first AS MATERIALIZED (
  SELECT * FROM picked UNION SELECT * FROM all_jobs UNION SELECT * FROM all_contacts UNION SELECT * FROM all_placements
), jobs AS MATERIALIZED (
  SELECT * FROM first f WHERE f.entity = 'jobs'
  UNION
  SELECT w.* FROM waiting w WHERE w.entity = 'jobs' AND w.jobadder_id IN (SELECT f.job_ref FROM first f WHERE f.entity = 'placements')
), named AS MATERIALIZED (
  SELECT CASE WHEN pg_input_is_valid(coalesce(r.edited_record, r.record), 'jsonb')
    THEN coalesce(r.edited_record, r.record)::jsonb -> 'contact' ->> 'contactId' END AS jobadder_id
  FROM jobs j JOIN jobadder_record r ON r.id = j.id
), contacts AS MATERIALIZED (
  SELECT * FROM first f WHERE f.entity = 'contacts'
  UNION
  SELECT w.* FROM waiting w WHERE w.entity = 'contacts' AND w.jobadder_id IN (SELECT n.jobadder_id FROM named n)
    AND NOT EXISTS (SELECT 1 FROM gone g WHERE g.id = w.id)
), companies AS MATERIALIZED (
  SELECT * FROM first f WHERE f.entity = 'companies'
  UNION
  SELECT w.* FROM waiting w WHERE w.entity = 'companies'
    AND w.jobadder_id IN (SELECT j.company_ref FROM jobs j UNION SELECT c.company_ref FROM contacts c)
), aside AS MATERIALIZED (
  SELECT r.entity, r.jobadder_id FROM jobadder_record r WHERE r.set_aside_at IS NOT NULL AND r.entity IN ('companies', 'jobs')
), stuck AS MATERIALIZED (
  SELECT j.jobadder_id FROM jobs j WHERE j.company_ref IN (SELECT a.jobadder_id FROM aside a WHERE a.entity = 'companies')
  UNION
  SELECT a.jobadder_id FROM aside a WHERE a.entity = 'jobs'
)
SELECT c.id, c.entity, false AS stays FROM companies c
UNION ALL
SELECT c.id, c.entity, (c.company_ref IN (SELECT a.jobadder_id FROM aside a WHERE a.entity = 'companies')) IS TRUE FROM contacts c
UNION ALL
SELECT j.id, j.entity, j.jobadder_id IN (SELECT s.jobadder_id FROM stuck s) FROM jobs j
UNION ALL
SELECT f.id, f.entity, (f.job_ref IN (SELECT s.jobadder_id FROM stuck s)) IS TRUE FROM first f WHERE f.entity = 'placements';

-- The companies and jobs left out now: what waits with them stays.
-- name: JobadderLeftOutWithOthers :many
SELECT id, entity FROM jobadder_record WHERE entity IN ('companies', 'jobs') AND set_aside_at IS NOT NULL;

-- The waiting jobs that name one of these contacts: they go live without
-- them (not those of a company left out, which stay).
-- name: JobadderJobsNaming :one
SELECT count(*)::int FROM jobadder_record r
WHERE r.entity = 'jobs' AND r.left_out = 'held'
  AND r.set_aside_at IS NULL
  AND (CASE WHEN pg_input_is_valid(coalesce(r.edited_record, r.record), 'jsonb')
         THEN coalesce(r.edited_record, r.record)::jsonb -> 'contact' ->> 'contactId' END
    IN (SELECT c.jobadder_id FROM jobadder_record c WHERE c.entity = 'contacts' AND c.id = ANY(@ids::text[]))) IS TRUE
  AND (r.company_ref IN (SELECT o.jobadder_id FROM jobadder_record o WHERE o.entity = 'companies' AND o.set_aside_at IS NOT NULL)) IS NOT TRUE;

-- Of these company names, those of a company left out, as edited or as
-- JobAdder sent it (its contacts and jobs give that): one of the same name
-- that JobAdder gives no record of is not made by its name either.
-- name: JobadderCompanyNamesSetAside :many
WITH aside AS MATERIALIZED (
  SELECT r.list_name AS name FROM jobadder_record r WHERE r.entity = 'companies' AND r.set_aside_at IS NOT NULL
  UNION
  SELECT app_normalize_text(CASE WHEN pg_input_is_valid(r.record, 'json') THEN r.record::json ->> 'name' END) FROM jobadder_record r
  WHERE r.entity = 'companies' AND r.set_aside_at IS NOT NULL AND r.edited_record IS NOT NULL
)
SELECT DISTINCT n::text AS name FROM unnest(@names::text[]) AS n
WHERE app_normalize_text(n) IN (SELECT a.name FROM aside a WHERE a.name <> '');

-- Of these JobAdder ids of a kind, those still waiting (left out, or
-- waiting with something left out): what hangs off one waits with it.
-- set_aside: left out itself.
-- name: JobadderStillWaiting :many
SELECT jobadder_id, (set_aside_at IS NOT NULL)::boolean AS set_aside FROM jobadder_record
WHERE entity = @entity AND jobadder_id = ANY(@jobadder_ids::text[]) AND left_out = 'held';

-- The JobAdder ids of the companies that are this one in HyPlug.
-- name: JobadderIDsOfCompany :many
SELECT jobadder_id FROM jobadder_record WHERE entity = 'companies' AND target_id = @company_id::text;

-- Saves a waiting record's edits (all NULL: back as JobAdder sent it), when
-- nobody saved since (version) and it is still waiting.
-- name: EditJobadderWaiting :execrows
UPDATE jobadder_record r SET edits = sqlc.narg(edits), edited_record = sqlc.narg(edited_record), scored_as = sqlc.narg(scored_as),
  edit_version = r.edit_version + 1, edited_by = @edited_by::text, edited_at = now()
WHERE r.id = @id AND r.edit_version = @version
  AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
  AND r.set_aside_at IS NULL;

-- The companies, or a company's contacts, waiting, by the words of a search
-- (company_refs: what contacts at the company name as theirs, its JobAdder
-- ids and its HyPlug id; empty for companies).
-- name: SearchJobadderWaitingChoices :many
SELECT r.id, r.jobadder_id, coalesce(r.edited_record, r.record)::text AS record
FROM jobadder_record r
WHERE r.entity = @entity::text AND (r.left_out = 'held' OR (r.entity = 'contacts' AND r.left_out = 'triaged'))
  AND r.set_aside_at IS NULL
  AND (r.entity <> 'contacts' OR r.company_ref = ANY(@company_refs::text[]))
  AND r.list_name LIKE ALL (ARRAY(SELECT '%' || app_normalize_text(w) || '%' FROM unnest(@words::text[]) AS w))
ORDER BY r.list_name, r.id
LIMIT @row_limit;

-- A company or contact merged into another in HyPlug (in the merge's
-- transaction, as the system): the JobAdder records it was are the one
-- kept's.
-- name: MoveJobadderTarget :exec
UPDATE jobadder_record SET target_id = @to_id::text WHERE entity = @entity AND target_id = @from_id::text;

-- And the records someone put on it by an edit, which name it by its HyPlug
-- id: read here, their edits written by MoveJobadderEdit.
-- name: JobadderEditsNaming :many
SELECT r.id, r.entity, r.record AS sent, r.record_sha256, r.edits FROM jobadder_record r
WHERE r.edits IS NOT NULL AND strpos(r.edits, '"' || @hyplug_id::text || '"') > 0
FOR UPDATE;

-- name: MoveJobadderEdit :exec
UPDATE jobadder_record SET edits = @edits::text, edited_record = @edited_record::text, scored_as = sqlc.narg(scored_as) WHERE id = @id;
