-- Queries owned by the documents module. Run inside a tenant-scoped transaction.

-- name: NewDocumentID :one
SELECT new_id('doc')::text AS id;

-- name: InsertDocument :one
-- created_by: who added it (the person whose edit or formatting it is, when a worker saves it).
INSERT INTO document (id, tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key, created_by)
VALUES (@id, app_current_tenant(), @candidate_id, @source, @file_name, @content_type, @size_bytes, @sha256, @storage_key, @created_by)
RETURNING *;

-- name: GetDocument :one
SELECT * FROM document WHERE id = @id;

-- name: ListDocumentsForCandidate :many
SELECT id, tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key,
       status, NULL::text AS extracted_text, page_count, extractor, error_message, extraction_warnings, created_by, created_at, updated_at,
       parse_status, NULL::jsonb AS parsed_profile, parser, pdf_status, pdf_key, pdf_error, parse_error, binned_at
FROM document WHERE candidate_id = @candidate_id AND (@with_references::boolean OR source <> 'reference')
ORDER BY id DESC;

-- name: SaveExtraction :one
UPDATE document SET
  status = @status,
  extracted_text = sqlc.narg(extracted_text),
  page_count = sqlc.narg(page_count),
  extractor = @extractor,
  error_message = sqlc.narg(error_message),
  extraction_warnings = @extraction_warnings,
  updated_at = now()
WHERE id = @id
RETURNING *;

-- name: QueueParse :one
UPDATE document SET parse_status = 'queued', parse_error = NULL, updated_at = now() WHERE id = @id RETURNING *;

-- The parser's result. The last result to land is kept (as before the AI
-- use ledger): a reading asked for again while one ran replaces it. A repeated
-- result is counted once in the ledger by its reading's own key.
-- name: SaveParse :one
UPDATE document SET
  parse_status = @parse_status,
  parse_error = sqlc.narg(parse_error),
  parsed_profile = sqlc.narg(parsed_profile),
  parser = sqlc.narg(parser),
  updated_at = now()
WHERE id = @id
RETURNING *;

-- name: MoveDocumentsToCandidate :execrows
UPDATE document SET candidate_id = @to_id WHERE candidate_id = @from_id;

-- name: QueuePdf :exec
UPDATE document SET pdf_status = 'queued', pdf_key = NULL, pdf_error = NULL WHERE id = @id;

-- A copy for a Word document that has none; no row when it has one or one is
-- being made (two asking at once queue it once).
-- name: QueuePdfIfNone :one
UPDATE document SET pdf_status = 'queued' WHERE id = @id AND pdf_status IS NULL RETURNING storage_key;

-- name: SavePdf :one
UPDATE document SET pdf_status = @pdf_status, pdf_key = sqlc.narg(pdf_key), pdf_error = sqlc.narg(pdf_error)
WHERE id = @id AND pdf_status = 'queued'
RETURNING id;

-- The text of the candidate's newest CV that was read (not one the app made).
-- name: LatestCvText :one
SELECT extracted_text::text FROM document
WHERE candidate_id = @candidate_id AND source NOT IN ('formatted', 'reference') AND extracted_text IS NOT NULL AND extracted_text <> ''
ORDER BY id DESC
LIMIT 1;

-- The candidate's newest CV (not one the app made, not in the bin), by when it was added.
-- name: NewestCVID :one
SELECT id FROM document
WHERE candidate_id = @candidate_id AND source NOT IN ('formatted', 'reference') AND binned_at IS NULL
ORDER BY id DESC
LIMIT 1;

-- The candidate's newest CV of some types that they sent (not one the app
-- made, not in the bin): their CV first, then a LinkedIn or JobStreet one,
-- then any other of their files.
-- name: NewestCVOfTypes :one
SELECT id FROM document
WHERE candidate_id = @candidate_id AND source NOT IN ('formatted', 'reference') AND binned_at IS NULL AND content_type = ANY(@content_types::text[])
ORDER BY CASE source WHEN 'original' THEN 0 WHEN 'linkedin' THEN 1 WHEN 'jobstreet' THEN 1 ELSE 2 END, id DESC
LIMIT 1;

-- A candidate's documents with their text, for a copy of their data.
-- name: ListDocumentTexts :many
SELECT id, source, file_name, status, extracted_text, created_at FROM document
WHERE candidate_id = @candidate_id ORDER BY id DESC LIMIT 200;

-- Possible candidates for a job: those whose CVs best match the job's
-- distinctive terms (weighted words and phrases; each candidate's best CV),
-- best first, leaving out the given candidates. The snippet marks the terms.
-- name: SearchCVs :many
-- Each term counts its weight times how rare it is in the company's CVs (a
-- word nearly every CV has counts for almost nothing). A CV needs two terms,
-- or one of the job's own words or acronyms (weight 2.5 and up), to be a
-- match at all. Its rank is its share of all the terms' worth (0 to 1).
WITH t AS (
  SELECT (@weights::real[])[u.i] AS weight, phraseto_tsquery('english', u.term) AS q
  FROM unnest(@terms::text[]) WITH ORDINALITY AS u(term, i)
), terms AS (
  SELECT q, max(weight) AS weight FROM t WHERE numnode(q) > 0 GROUP BY q
), n AS (
  SELECT greatest(count(*), 1)::real AS total FROM cv_search
), w AS (
  SELECT terms.q, terms.weight, terms.weight * ln(1 + n.total / (1 + (SELECT count(*) FROM cv_search s WHERE s.terms @@ terms.q)))::real AS score
  FROM terms, n
), scored AS (
  SELECT s.candidate_id, s.document_id, sum(w.score)::real AS rank, count(*) AS hits, max(w.weight) AS top
  FROM cv_search s JOIN w ON s.terms @@ w.q
  WHERE NOT (s.candidate_id = ANY (@exclude::text[]))
  GROUP BY s.candidate_id, s.document_id
), best AS (
  SELECT DISTINCT ON (candidate_id) candidate_id, document_id, rank
  FROM scored
  WHERE hits >= 2 OR top >= 2.5
  ORDER BY candidate_id, rank DESC
), q AS (
  SELECT string_agg(terms.q::text, ' | ')::tsquery AS query FROM terms
), worth AS (
  SELECT greatest(sum(score), 0.0001)::real AS total FROM w
)
SELECT b.candidate_id, (b.rank / worth.total)::real AS rank,
       ts_headline('english', d.extracted_text, q.query,
         'MaxFragments=2, MaxWords=14, MinWords=6, FragmentDelimiter=" ... ", StartSel=[[, StopSel=]]')::text AS snippet
FROM best b JOIN document d ON d.id = b.document_id, q, worth
ORDER BY b.rank DESC, b.candidate_id
LIMIT @row_limit;

-- name: RecordAIUse :exec
INSERT INTO document_ai_use (tenant_id, document_id, tokens) VALUES (app_current_tenant(), @document_id, @tokens);

-- Advanced search: the candidates with a CV (read, not formatted) matching
-- a boolean search (as a text search query), up to a limit of CVs. A
-- candidate with two matching CVs comes twice (the caller drops repeats):
-- DISTINCT would read every match before the first one is returned, which
-- for a common word is most of the CVs.
-- name: CandidatesWithMatchingCV :many
SELECT candidate_id::text FROM cv_search
WHERE terms @@ to_tsquery('english', @ts::text)
LIMIT sqlc.narg(row_limit)::int;

-- Where each candidate's best matching CV matches: the words found between
-- [[ and ]].
-- name: CVSnippets :many
WITH q AS (SELECT to_tsquery('english', @ts::text) AS query),
best AS (
  SELECT DISTINCT ON (s.candidate_id) s.candidate_id, s.document_id
  FROM cv_search s, q
  WHERE s.candidate_id = ANY (@candidate_ids::text[]) AND s.terms @@ q.query
  ORDER BY s.candidate_id, ts_rank_cd(s.terms, q.query, 32) DESC, s.document_id DESC
)
SELECT b.candidate_id::text AS candidate_id,
       ts_headline('english', d.extracted_text, q.query,
         'MaxFragments=2, MaxWords=18, MinWords=8, FragmentDelimiter=" ... ", StartSel=[[, StopSel=]]')::text AS snippet
FROM best b JOIN document d ON d.id = b.document_id, q;

-- A document's whole text with a search's words marked (between \x01 and
-- \x02, characters no CV text holds).
-- name: HighlightDocumentText :one
SELECT ts_headline('english', coalesce(extracted_text, ''), to_tsquery('english', @ts::text),
         'HighlightAll=true, StartSel=' || chr(1) || ', StopSel=' || chr(2))::text AS marked
FROM document WHERE id = @id;

-- AI candidate search: the given candidates ordered by how many words their
-- CVs share with a job description (each candidate's best CV), best first.
-- Those whose CVs share none are left out.
-- name: RankCVsByText :many
WITH q AS (
  SELECT string_agg(quote_literal(l), ' | ')::tsquery AS query
  FROM unnest(tsvector_to_array(to_tsvector('english', @job_text::text))) AS l
)
SELECT s.candidate_id::text AS candidate_id, max(ts_rank_cd(s.terms, q.query, 32))::real AS rank
FROM cv_search s, q
WHERE q.query IS NOT NULL AND s.candidate_id = ANY (@candidate_ids::text[]) AND s.terms @@ q.query
GROUP BY s.candidate_id
ORDER BY rank DESC, s.candidate_id
LIMIT @row_limit;

-- A formatted CV's file name, or no row (not a formatted CV, one in the Bin
-- (replaced by a saved edit meanwhile), or not one the user may see).
-- name: FormattedDocumentName :one
SELECT file_name FROM document WHERE id = @id AND source = 'formatted' AND binned_at IS NULL;

-- A formatted CV renamed: the name it had, or no row (not a formatted CV, one
-- in the Bin, or not one the user may see).
-- name: RenameFormattedDocument :one
WITH was AS (
  SELECT w.id AS doc_id, w.file_name AS old_name FROM document w
  WHERE w.id = @id AND w.source = 'formatted' AND w.binned_at IS NULL FOR UPDATE
)
UPDATE document d SET file_name = @file_name, updated_at = now()
FROM was WHERE d.id = was.doc_id
RETURNING was.old_name;

-- A formatted CV deleted (the service checks it is one); its files are
-- removed after the transaction.
-- name: DeleteFormattedDocument :one
DELETE FROM document WHERE id = @id AND source = 'formatted'
RETURNING storage_key, pdf_key;

-- CVs with exactly this content (oldest first), of one candidate or any.
-- name: DocumentsWithContent :many
SELECT id, candidate_id, file_name, sha256, created_at FROM document
WHERE sha256 = ANY(@sums::text[]) AND (sqlc.narg(candidate_id)::text IS NULL OR candidate_id = sqlc.narg(candidate_id)::text)
  AND source NOT IN ('formatted', 'reference')
ORDER BY created_at;

-- CVs with one of these file names, ignoring case, of one candidate or any.
-- name: DocumentsNamed :many
SELECT id, candidate_id, file_name, sha256, created_at FROM document
WHERE lower(file_name) = ANY(@names::text[]) AND (sqlc.narg(candidate_id)::text IS NULL OR candidate_id = sqlc.narg(candidate_id)::text)
  AND source NOT IN ('formatted', 'reference')
ORDER BY created_at DESC
LIMIT 500;

-- A candidate deleted for good (the Bin): their documents, and the stored files to remove.
-- name: PurgeCandidateDocuments :many
DELETE FROM document WHERE candidate_id = @candidate_id RETURNING storage_key, pdf_key;

-- A document's candidate, kind and text (for other modules reading a CV just read).
-- Whose a document is and what kind, without its text.
-- name: DocumentOwner :one
SELECT candidate_id, source FROM document WHERE id = @id;

-- name: CVTextOf :one
SELECT candidate_id, source, coalesce(extracted_text, '')::text AS text FROM document WHERE id = @id;

-- name: LockCandidateCVs :exec
SELECT pg_advisory_xact_lock(hashtextextended(app_current_tenant() || ':candidate-cvs:' || @candidate_id::text, 0));

-- A candidate's active CVs of one category (formatted or not); reference
-- files are not CVs and take no slot.
-- name: CVsInCategory :many
SELECT id FROM document WHERE candidate_id = @candidate_id AND binned_at IS NULL AND source <> 'reference'
  AND (source = 'formatted') = @formatted::boolean;

-- How many files a candidate keeps now (all of them, those the caller may not see too).
-- name: CandidateFileCount :one
SELECT app_candidate_file_count(@candidate_id::text)::integer AS files;

-- name: BinDocument :execrows
UPDATE document SET binned_at = now(), updated_at = now() WHERE id = @id AND binned_at IS NULL;

-- name: RestoreBinnedDocument :execrows
UPDATE document SET binned_at = NULL, updated_at = now() WHERE id = @id AND binned_at IS NOT NULL;

-- name: PurgeBinnedDocument :one
DELETE FROM document WHERE id = @id AND binned_at IS NOT NULL RETURNING storage_key,pdf_key;

-- Search by meaning: each candidate's newest CV with text that they sent
-- (their CV first, then a LinkedIn or JobStreet one; not one the app made,
-- not in the bin).
-- Which CV NewestCVTexts gives for each, and which reading of it, without its text.
-- name: NewestCVKeys :many
SELECT DISTINCT ON (candidate_id) candidate_id, id, updated_at
FROM document
WHERE candidate_id = ANY(@candidate_ids::text[]) AND source <> 'formatted' AND binned_at IS NULL
  AND extracted_text IS NOT NULL AND extracted_text <> '' AND source IN ('original', 'linkedin', 'jobstreet')
ORDER BY candidate_id, CASE source WHEN 'original' THEN 0 ELSE 1 END, id DESC;

-- name: NewestCVTexts :many
SELECT DISTINCT ON (candidate_id) candidate_id, id, extracted_text::text AS text
FROM document
WHERE candidate_id = ANY(@candidate_ids::text[]) AND source <> 'formatted' AND binned_at IS NULL
  AND extracted_text IS NOT NULL AND extracted_text <> '' AND source IN ('original', 'linkedin', 'jobstreet')
ORDER BY candidate_id, CASE source WHEN 'original' THEN 0 ELSE 1 END, id DESC;

-- Whether the transaction's user may see salaries (a formatted CV made with
-- the salary is only theirs to open).
-- name: MaySeeSalary :one
SELECT app_has_permission('candidates.compensation:read')::boolean AS may;

-- Reading a file's text again after it failed: shown as being read until
-- the worker's result (the details are read after it, as on upload).
-- name: RequeueExtraction :one
UPDATE document SET status = 'queued', error_message = NULL, updated_at = now() WHERE id = @id AND status = 'failed' RETURNING *;

-- The text could not be read, for good (the worker gave up, or it stopped
-- and nothing is left to finish it): only while still shown as being read.
-- name: FailExtraction :one
UPDATE document SET status = 'failed', error_message = @error_message, updated_at = now()
WHERE id = @id AND status = 'queued'
RETURNING *;

-- A reading of the details that ended without a result: back to the
-- details read before (parsed, with why the new reading failed as a
-- warning), or failed when there are none. Only while still being read.
-- name: EndParse :one
UPDATE document SET
  parse_status = CASE WHEN parsed_profile IS NULL THEN 'failed' ELSE 'parsed' END,
  parse_error = CASE WHEN parsed_profile IS NULL THEN @failed_error::text ELSE @kept_warning::text END,
  updated_at = now()
WHERE id = @id AND parse_status = 'queued'
RETURNING *;

-- A Word document's PDF copy made again after it failed (a person asked:
-- "Make the PDF again"), from its file.
-- name: QueuePdfAgain :one
UPDATE document SET pdf_status = 'queued', pdf_error = NULL WHERE id = @id AND pdf_status = 'failed' RETURNING storage_key;

-- The document, locked until the transaction ends: ending a reading waits
-- for one asked for at the same moment (and then sees its job).
-- name: LockDocument :one
SELECT id FROM document WHERE id = @id FOR UPDATE;

-- Documents left "being read" with no job to finish them, in every company,
-- oldest first, leaving out skip (ones the upkeep could not set right lately).
-- name: ReadingStuck :many
SELECT tenant_id::text AS tenant_id, document_id::text AS document_id
FROM document_reading_stuck(make_interval(secs => @older_seconds::float8), @max_count::integer, @skip::text[]);

-- A CV's text for Lead finder: whose it is, its kind, whether it was read,
-- and whether it is in the bin.
-- name: CVForLeads :one
SELECT candidate_id, source, status, (binned_at IS NOT NULL)::boolean AS binned, coalesce(extracted_text, '')::text AS text
FROM document WHERE id = @id;

-- Reference files (1.158.0): a referee's letter or form kept with a
-- reference check. Row-level security shows them only to those who may read
-- sensitive notes.
-- Which of these reference files are on CV and files (not deleted, not in the Bin).
-- name: VisibleReferenceFiles :many
SELECT id FROM document WHERE id = ANY(@ids::text[]) AND source = 'reference';

-- A reference file deleted (from CV and files, or with its reference check);
-- one in the Bin is left to it. Its files are removed after the transaction.
-- name: DeleteReferenceFile :one
DELETE FROM document WHERE id = @id AND source = 'reference'
RETURNING candidate_id, storage_key, pdf_key;

-- A candidate merge moves the duplicate's reference files too, even those the
-- person merging may not see (00270).
-- name: MoveReferenceFiles :exec
SELECT app_move_candidate_reference_files(@from_id::text, @to_id::text);

-- How many reference files a copy of a candidate's data leaves out, for a
-- user who may not read sensitive notes (a number only, 00271).
-- name: HiddenReferenceFiles :one
SELECT app_hidden_reference_files(@candidate_id::text)::integer AS hidden;

-- What a CV's details were last read from: its text's fingerprint, the
-- reader, and the AI's answers for that text (reading it again replays them).
-- name: GetReading :one
SELECT text_sha256, reader, ai_answers FROM document_reading WHERE document_id = @document_id;

-- A reading saved: the AI's answers are kept for the same text when this
-- reading asked it nothing new, and dropped once the text is another.
-- name: SaveReading :exec
INSERT INTO document_reading (document_id, tenant_id, text_sha256, reader, ai_answers, ai_checks_saved)
VALUES (@document_id, app_current_tenant(), @text_sha256, @reader, coalesce(sqlc.narg(ai_answers)::jsonb, '[]'::jsonb), @ai_checks_saved)
ON CONFLICT (document_id) DO UPDATE
SET reader = EXCLUDED.reader,
    ai_checks_saved = EXCLUDED.ai_checks_saved,
    ai_answers = CASE WHEN sqlc.narg(ai_answers)::jsonb IS NOT NULL THEN EXCLUDED.ai_answers
                      WHEN document_reading.text_sha256 = EXCLUDED.text_sha256 THEN document_reading.ai_answers
                      ELSE '[]'::jsonb END,
    text_sha256 = EXCLUDED.text_sha256,
    updated_at = now();

-- CV readings corrected (cv_reading_correction): the field, the CV, the
-- candidate, the reader that read it, who and when; never the values.
-- name: RecordCorrection :exec
INSERT INTO cv_reading_correction (tenant_id, document_id, candidate_id, field, kind, reader, actor_id)
VALUES (app_current_tenant(), @document_id, @candidate_id, sqlc.narg(field), @kind, @reader, sqlc.narg(actor_id));

-- "This was read wrong": once per CV (flagged again, the first flag stays).
-- name: FlagReadWrong :execrows
INSERT INTO cv_reading_correction (tenant_id, document_id, candidate_id, kind, reader, actor_id)
VALUES (app_current_tenant(), @document_id, @candidate_id, 'read_wrong', @reader, sqlc.narg(actor_id))
ON CONFLICT (document_id) WHERE kind = 'read_wrong' DO NOTHING;

-- name: UnflagReadWrong :execrows
DELETE FROM cv_reading_correction WHERE document_id = @document_id AND kind = 'read_wrong';

-- name: IsReadWrong :one
SELECT EXISTS (SELECT 1 FROM cv_reading_correction WHERE document_id = @document_id AND kind = 'read_wrong') AS read_wrong;

-- A candidate's CVs read, newest first, with what each reading gave (the
-- values a person changes are checked against them, never stored).
-- name: ParsedCVsOf :many
SELECT id, parsed_profile, coalesce(parser, '') AS parser FROM document
WHERE candidate_id = @candidate_id AND source <> 'reference' AND source <> 'formatted' AND parsed_profile IS NOT NULL
ORDER BY id DESC
LIMIT 5;

-- Counts for Settings › System: per field (flags are field-less).
-- name: CorrectionsByField :many
SELECT coalesce(field, '') AS field, kind, count(*)::integer AS n FROM cv_reading_correction
GROUP BY field, kind ORDER BY field, kind;

-- name: CorrectionsByReader :many
SELECT reader, count(*) FILTER (WHERE kind <> 'read_wrong')::integer AS corrected,
       count(*) FILTER (WHERE kind = 'read_wrong')::integer AS read_wrong,
       count(DISTINCT document_id)::integer AS cvs
FROM cv_reading_correction GROUP BY reader ORDER BY max(created_at) DESC LIMIT 50;

-- The newest corrections, each with its CV (the candidate it is on now).
-- name: ListCorrections :many
SELECT r.id, r.document_id, d.candidate_id, d.file_name, r.field, r.kind, r.reader, r.actor_id, r.created_at
FROM cv_reading_correction r JOIN document d ON d.id = r.document_id
ORDER BY r.created_at DESC, r.id DESC
LIMIT @max_rows;

-- name: CountCorrections :one
SELECT count(*)::integer AS n FROM cv_reading_correction;

-- hp cv-recheck: the CVs corrected or flagged, with their text, to be read
-- again with the current rules. hp runs on the database owner's connection,
-- where row-level security does not apply: the re-check queries name the
-- company themselves.
-- name: CorrectedCVs :many
SELECT d.id, d.extracted_text::text AS extracted_text, d.file_name FROM document d
WHERE d.tenant_id = app_current_tenant() AND d.extracted_text IS NOT NULL AND d.binned_at IS NULL
  AND EXISTS (SELECT 1 FROM cv_reading_correction r WHERE r.document_id = d.id)
ORDER BY d.id
LIMIT @max_rows;

-- A run's readings are kept 30 days, to be counted again (hp cv-recheck -batch).
-- name: ForgetOldRechecks :exec
DELETE FROM document_recheck WHERE tenant_id = app_current_tenant() AND created_at < now() - interval '30 days';

-- name: SaveRecheck :exec
INSERT INTO document_recheck (batch_id, document_id, tenant_id, profile, reader)
VALUES (@batch_id, @document_id, app_current_tenant(), sqlc.narg(profile), sqlc.narg(reader))
ON CONFLICT (batch_id, document_id) DO UPDATE SET profile = EXCLUDED.profile, reader = EXCLUDED.reader, created_at = now();

-- What a batch read, beside each CV's reading before and its corrections.
-- name: RecheckRows :many
SELECT k.document_id, d.candidate_id, k.profile AS reread, k.reader, d.parsed_profile AS before,
       coalesce((SELECT array_agg(coalesce(r.field, '') || ':' || r.kind ORDER BY r.created_at)
                 FROM cv_reading_correction r WHERE r.document_id = k.document_id), '{}')::text[] AS corrections
FROM document_recheck k JOIN document d ON d.id = k.document_id
WHERE k.batch_id = @batch_id AND k.tenant_id = app_current_tenant()
ORDER BY k.document_id;

-- name: RecheckCount :one
SELECT count(*)::integer AS n FROM document_recheck WHERE batch_id = @batch_id AND tenant_id = app_current_tenant();

-- The CV reader learns from corrections (1.194.0). The company's CVs a
-- person reviewed (any correction or flag), newest first, with their text
-- and the fields corrected, for a training run. Not in the Bin, not a
-- formatted CV or a referee's file. hp runs these on the database owner's
-- connection, where row-level security does not apply: they name the
-- company themselves.
-- name: LearningCVs :many
SELECT d.id, d.candidate_id, d.extracted_text::text AS extracted_text, d.file_name,
       coalesce((SELECT array_agg(DISTINCT r.field ORDER BY r.field) FROM cv_reading_correction r
                 WHERE r.document_id = d.id AND r.field IS NOT NULL), '{}')::text[] AS corrected
FROM document d
WHERE d.tenant_id = app_current_tenant() AND d.extracted_text IS NOT NULL AND d.binned_at IS NULL
  AND d.source NOT IN ('reference', 'formatted')
  AND EXISTS (SELECT 1 FROM cv_reading_correction r WHERE r.document_id = d.id)
ORDER BY d.id DESC
LIMIT @max_rows;

-- hp cv-accuracy: the same CVs with their reading now and its corrections (field:kind).
-- name: AccuracyCVs :many
SELECT d.id, d.candidate_id, d.parsed_profile, coalesce(d.parser, '') AS parser,
       coalesce((SELECT array_agg(coalesce(r.field, '') || ':' || r.kind ORDER BY r.created_at)
                 FROM cv_reading_correction r WHERE r.document_id = d.id), '{}')::text[] AS corrections
FROM document d
WHERE d.tenant_id = app_current_tenant() AND d.parsed_profile IS NOT NULL AND d.binned_at IS NULL
  AND d.source NOT IN ('reference', 'formatted')
  AND EXISTS (SELECT 1 FROM cv_reading_correction r WHERE r.document_id = d.id)
ORDER BY d.id DESC
LIMIT @max_rows;

-- The companies with corrections (only their ids), and how many of the fields the scorer learns.
-- name: LearningTenants :many
SELECT t.tenant_id::text AS tenant_id, t.corrections::integer AS corrections FROM cv_reading_correction_tenants() AS t;

-- Training runs, the same for the whole server: one at a time is started.
-- name: LockLearning :exec
SELECT pg_advisory_xact_lock(hashtext('cv_reader.run'));

-- A run left unfinished a day (a batch that never came back) is given up.
-- name: GiveUpStaleLearning :exec
UPDATE cv_reader_run SET finished_at = now() WHERE finished_at IS NULL AND started_at < now() - interval '1 day';

-- name: ForgetFinishedLearning :exec
DELETE FROM cv_reader_batch b USING cv_reader_run r WHERE r.id = b.run_id AND r.finished_at IS NOT NULL;

-- Whether the weekly training is due: no run started in the last week.
-- name: LearningDue :one
SELECT NOT EXISTS (SELECT 1 FROM cv_reader_run WHERE started_at > now() - interval '7 days') AS due;

-- name: InsertLearningRun :exec
INSERT INTO cv_reader_run (id, started_by, min_corrections) VALUES (@id, @started_by, @min_corrections);

-- name: SetLearningQueued :exec
UPDATE cv_reader_run SET batches = @batches, examples = @examples, corrections = @corrections WHERE id = @id;

-- name: LockLearningRun :one
SELECT id, batches, examples, corrections, min_corrections, fit_queued_at, finished_at, version, started_at
FROM cv_reader_run WHERE id = @id FOR UPDATE;

-- name: LearningRun :one
SELECT id, batches, examples, corrections, min_corrections, fit_queued_at, finished_at, version, started_at,
       (SELECT count(*) FROM cv_reader_batch b WHERE b.run_id = cv_reader_run.id)::integer AS batches_in
FROM cv_reader_run WHERE id = @id;

-- name: SaveLearningBatch :exec
INSERT INTO cv_reader_batch (run_id, batch, features, rows) VALUES (@run_id, @batch, @features, @rows)
ON CONFLICT (run_id, batch) DO UPDATE SET features = EXCLUDED.features, rows = EXCLUDED.rows;

-- name: CountLearningBatches :one
SELECT count(*)::integer AS n FROM cv_reader_batch WHERE run_id = @run_id;

-- name: LearningBatches :many
SELECT batch, features, rows FROM cv_reader_batch WHERE run_id = @run_id ORDER BY batch;

-- name: MarkLearningFitQueued :exec
UPDATE cv_reader_run SET fit_queued_at = now() WHERE id = @id;

-- The next version, under LockLearning.
-- name: SaveLearnedModel :one
INSERT INTO cv_reader_model (version, run_id, features, fields, examples, corrections, min_corrections, active)
SELECT coalesce(max(version), 0) + 1, @run_id, @features, @fields, @examples, @corrections, @min_corrections, @active
FROM cv_reader_model
RETURNING version;

-- name: FinishLearningRun :exec
UPDATE cv_reader_run SET finished_at = now(), version = sqlc.narg(version) WHERE id = @id;

-- name: ForgetLearningBatches :exec
DELETE FROM cv_reader_batch WHERE run_id = @run_id;

-- The newest twenty learned scorers are kept (numbers only).
-- name: ForgetOldModels :exec
DELETE FROM cv_reader_model WHERE version <= (SELECT max(version) - 20 FROM cv_reader_model);

-- The newest learned scorer (readings use it when it is active).
-- name: NewestLearnedModel :one
SELECT version, features, fields, examples, corrections, min_corrections, active, trained_at
FROM cv_reader_model ORDER BY version DESC LIMIT 1;

-- Of the company's CVs' latest readings, the name, email and phone checks the AI did not need.
-- name: AIChecksSaved :one
SELECT coalesce(sum(ai_checks_saved), 0)::integer AS n FROM document_reading WHERE tenant_id = app_current_tenant();
