-- Queries owned by the documents module. Run inside a tenant-scoped transaction.

-- name: NewDocumentID :one
SELECT new_id('doc')::text AS id;

-- A CV from an archive, put among the candidate's own by the date it has there
-- (at; none: behind them all): in front of the first of them, from the newest
-- on, that it is newer than (o), and so behind the one before that (u). It is
-- newer than those that are older there (over) and older than those newer there
-- (under), whatever they are dated here; for the others their date here says.
-- So an old CV never passes for their newest, nor does one stay it that is
-- older than this. Its id is made from its date too, as which is the newest is
-- asked by either: a minute after o, as the ids were made as each was added, a
-- little after their created_at; a second before u, or half way when that is
-- nearer. Those in the Bin, and files that are not their own CVs, do not count.
-- One brought in with others stays behind the one added just before it (behind)
-- whatever their dates: that one is more surely their CV (a certificate is not).
-- name: PlaceArchivedDocument :one
WITH own AS (
  SELECT d.id, d.created_at AS at,
    d.id = ANY(coalesce(@under::text[], '{}')) OR (NOT d.id = ANY(coalesce(@over::text[], '{}')) AND coalesce(d.created_at >= sqlc.narg(at)::timestamptz, true)) AS ahead
  FROM document d
  WHERE d.candidate_id = @candidate_id AND d.binned_at IS NULL AND d.source NOT IN ('formatted', 'reference')
)
SELECT new_id_at('doc', p.at)::text AS id, p.at::timestamptz AS created_at
FROM (SELECT CASE WHEN m.at >= b.at THEN b.at - interval '1 second' ELSE m.at END AS at
FROM (SELECT least(now(),
    CASE WHEN o.at >= sqlc.narg(at)::timestamptz THEN o.at + interval '1 minute' ELSE sqlc.narg(at)::timestamptz END,
    CASE WHEN o.at < u.at THEN greatest(u.at - interval '1 second', o.at + (u.at - o.at) / 2) ELSE u.at - interval '1 second' END) AS at
  FROM (SELECT 1) one
  LEFT JOIN (SELECT own.at, own.id FROM own WHERE NOT own.ahead ORDER BY own.at DESC, own.id DESC LIMIT 1) o ON true
  LEFT JOIN LATERAL (SELECT min(own.at) AS at FROM own WHERE o.id IS NULL OR (own.at, own.id) > (o.at, o.id)) u ON true) m
  LEFT JOIN own b ON b.id = @behind::text) p;

-- name: InsertDocument :one
-- created_by: who added it (the person whose edit or formatting it is, when a worker saves it).
-- imported: it came with an import (AddImported): the free rules alone read it (read_free), until a person asks.
-- created_at: now, or an archive's date (PlaceArchivedDocument).
-- is_main: it is the candidate's main CV from the start, by itself (BecomesMainCV).
INSERT INTO document (id, tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key, created_by, imported, read_free, created_at, is_main, main_auto)
VALUES (@id, app_current_tenant(), @candidate_id, @source, @file_name, @content_type, @size_bytes, @sha256, @storage_key, @created_by, @imported, @imported,
  coalesce(sqlc.narg(created_at)::timestamptz, now()), @is_main, @is_main)
RETURNING *;

-- name: GetDocument :one
SELECT * FROM document WHERE id = @id;

-- name: ListDocumentsForCandidate :many
SELECT id, tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key,
       status, NULL::text AS extracted_text, page_count, extractor, error_message, extraction_warnings, created_by, created_at, updated_at,
       parse_status, NULL::jsonb AS parsed_profile, parser, pdf_status, pdf_key, pdf_error, parse_error, binned_at,
       is_main, first_source, imported, read_free, main_auto
FROM document WHERE candidate_id = @candidate_id AND (@with_references::boolean OR source <> 'reference')
ORDER BY created_at DESC, id DESC;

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

-- A person asked for this one CV of an import to be read again: with the AI
-- from now on. Nothing else paid starts from it (imported stays).
-- name: ReadWithAI :exec
UPDATE document SET read_free = false WHERE id = @id;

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

-- name: QueuePdf :exec
UPDATE document SET pdf_status = 'queued', pdf_key = NULL, pdf_error = NULL WHERE id = @id;

-- A copy for a Word document that has none; no row when it has one or one is
-- being made (two asking at once queue it once).
-- name: QueuePdfIfNone :one
UPDATE document SET pdf_status = 'queued' WHERE id = @id AND pdf_status IS NULL RETURNING storage_key;

-- The PDF asked for, or one made again (UncheckedPdfs) in place of the one there.
-- name: SavePdf :one
UPDATE document SET pdf_status = @pdf_status, pdf_key = sqlc.narg(pdf_key), pdf_error = sqlc.narg(pdf_error)
WHERE id = @id AND (pdf_status = 'queued' OR strpos(pdf_key, @mark::text) = 0)
RETURNING id;

-- The formatted CVs whose PDF is from before PDFs were compared with their
-- Word file (no mark in its key), those named first, then newest first,
-- leaving out skip (ones that could not be made again lately).
-- name: UncheckedPdfs :many
SELECT id, storage_key FROM document
WHERE source = 'formatted' AND strpos(pdf_key, @mark::text) = 0 AND binned_at IS NULL
  AND id NOT IN (SELECT unnest(@skip::text[]))
ORDER BY (id IN (SELECT unnest(@first::text[]))) DESC, id DESC LIMIT @max_count
FOR UPDATE SKIP LOCKED;

-- The text of the candidate's newest CV that was read (not one the app made).
-- name: LatestCvText :one
SELECT extracted_text::text FROM document
WHERE candidate_id = @candidate_id AND source NOT IN ('formatted', 'reference') AND extracted_text IS NOT NULL AND extracted_text <> ''
ORDER BY id DESC
LIMIT 1;

-- Whether the CV LatestCvText gives came with an import (no row: they have none).
-- name: LatestCvImported :one
SELECT imported FROM document
WHERE candidate_id = @candidate_id AND source NOT IN ('formatted', 'reference') AND extracted_text IS NOT NULL AND extracted_text <> ''
ORDER BY id DESC
LIMIT 1;

-- CVs that came with an import still to be read (document_imported_waiting_idx).
-- name: CountImportedWaiting :one
SELECT document_imported_waiting();

-- The candidate's CVs (none the app made, none in the bin), the last added first.
-- name: OwnCVIDs :many
SELECT id FROM document
WHERE candidate_id = @candidate_id AND source NOT IN ('formatted', 'reference') AND binned_at IS NULL
ORDER BY id DESC;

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

-- How much of the terms' worth each of these candidates' CVs has: SearchCVs'
-- rank (change both together), of everyone asked for and without the snippets.
-- name: CVWordRanks :many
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
  WHERE s.candidate_id = ANY (@candidate_ids::text[])
  GROUP BY s.candidate_id, s.document_id
), worth AS (
  SELECT greatest(sum(score), 0.0001)::real AS total FROM w
)
SELECT scored.candidate_id::text AS candidate_id, (max(scored.rank) / max(worth.total))::real AS rank
FROM scored, worth
WHERE scored.hits >= 2 OR scored.top >= 2.5
GROUP BY scored.candidate_id;

-- How much of these lines (what a job asks for) each of these candidates'
-- CVs says, on average: of each line, the share of its words the CV has (0 to
-- 1; none at all: left out). The words are app_cv_words' (00367), not the
-- search's. Each CV's are unpacked once (|| '' in a list of its own), not
-- again for every word asked for.
-- name: CVLineShares :many
WITH word AS (
  SELECT u.line, x AS lexeme, 1.0::real / count(*) OVER (PARTITION BY u.line) AS part
  FROM unnest(@lines::text[]) WITH ORDINALITY AS u(said, line), unnest(tsvector_to_array(app_cv_words(u.said))) AS x
), asked AS MATERIALIZED (
  SELECT quote_literal(lexeme)::tsquery AS q, sum(part) / (SELECT count(DISTINCT line) FROM word) AS part
  FROM word GROUP BY lexeme
), cv AS MATERIALIZED (
  SELECT c.candidate_id, c.words || ''::tsvector AS words
  FROM unnest(@candidate_ids::text[]) AS who(id) JOIN cv_search c ON c.candidate_id = who.id
)
SELECT cv.candidate_id::text AS candidate_id, max(said.share)::real AS share
FROM cv CROSS JOIN LATERAL (SELECT sum(asked.part) AS share FROM asked WHERE cv.words @@ asked.q) AS said
WHERE said.share IS NOT NULL
GROUP BY cv.candidate_id;

-- ... and where in each CV the words of each line stand: a row for each word
-- (lexeme) of a line a CV has (words: how many the line has).
-- name: CVLineWords :many
WITH word AS (
  SELECT u.line, x AS lexeme, count(*) OVER (PARTITION BY u.line) AS words
  FROM unnest(@lines::text[]) WITH ORDINALITY AS u(said, line), unnest(tsvector_to_array(app_cv_words(u.said))) AS x
)
SELECT c.candidate_id::text AS candidate_id, c.document_id::text AS document_id, word.line::int AS line, word.words::int AS words,
       word.lexeme::text AS lexeme, has.positions::int[] AS places
FROM cv_search c CROSS JOIN LATERAL unnest(c.words) AS has(lexeme, positions, weights) JOIN word ON word.lexeme = has.lexeme
WHERE c.candidate_id = ANY (@candidate_ids::text[])
ORDER BY c.candidate_id, c.document_id, word.line;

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
DELETE FROM document WHERE id = @id AND source = 'formatted' AND coalesce(first_source, 'formatted') = 'formatted' -- one the candidate sent, tagged formatted, is kept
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
SELECT candidate_id, source, read_free FROM document WHERE id = @id;

-- name: CVTextOf :one
SELECT candidate_id, source, coalesce(extracted_text, '')::text AS text FROM document WHERE id = @id;

-- name: LockCandidateCVs :exec
SELECT pg_advisory_xact_lock(hashtextextended(app_current_tenant() || ':candidate-cvs:' || @candidate_id::text, 0));

-- A candidate's active CVs of one category (formatted or not); reference
-- files are not CVs and take no slot.
-- name: CVsInCategory :many
SELECT id FROM document WHERE candidate_id = @candidate_id AND binned_at IS NULL AND source <> 'reference'
  AND (source = 'formatted') = @formatted::boolean;

-- The first of an archive's CVs on a full profile that a newer one from there
-- may take the place of (over: the oldest there first); never one a person made
-- their main CV, and one that is it by itself only when there is no other.
-- name: OldestArchivedCV :one
SELECT id, is_main FROM document
WHERE candidate_id = @candidate_id AND id = ANY(@over::text[]) AND binned_at IS NULL AND source NOT IN ('formatted', 'reference')
  AND (NOT is_main OR main_auto)
ORDER BY is_main, array_position(@over::text[], id) LIMIT 1;

-- How many files a candidate keeps now (all of them, those the caller may not see too).
-- name: CandidateFileCount :one
SELECT app_candidate_file_count(@candidate_id::text)::integer AS files;

-- name: BinDocument :execrows
UPDATE document SET binned_at = now(), is_main = false, updated_at = now() WHERE id = @id AND binned_at IS NULL;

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
-- for one asked for at the same moment (and then sees its job). Not its key: a
-- save that names the document (cv_reading_correction) does not wait for it.
-- name: LockDocument :one
SELECT id FROM document WHERE id = @id FOR NO KEY UPDATE;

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

-- A candidate's own CVs, held until the transaction ends.
-- name: LockOwnCVs :exec
SELECT 1 FROM document WHERE candidate_id = @candidate_id AND binned_at IS NULL AND source NOT IN ('formatted', 'reference') ORDER BY id FOR NO KEY UPDATE;

-- Read while its candidate was in the Bin (00372), or not (any more).
-- name: SetReadingMissed :exec
UPDATE document_reading SET missed = @missed WHERE document_id = @document_id AND missed <> @missed;

-- name: MissedReadings :many
SELECT r.document_id FROM document_reading r JOIN document d ON d.id = r.document_id
WHERE d.candidate_id = @candidate_id AND d.binned_at IS NULL AND r.missed ORDER BY r.document_id;

-- When a CV was read: now, for a reading this transaction saved, or the first time.
-- name: ReadingSavedAt :one
SELECT (CASE WHEN updated_at = now() THEN updated_at ELSE first_read_at END)::timestamptz AS at FROM document_reading WHERE document_id = @document_id;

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

-- A candidate merge that can be undone for 30 days (1.192.0): the files it
-- moved, by id, and only those back. Reference files the person may not see
-- move through app_move_candidate_reference_files_noted (all of them when
-- only_ids is NULL).
-- name: MoveDocumentsToCandidateNoted :many
-- keep_main: the duplicate's main CV is the kept one's now (main_cv.go), else the kept one's stays theirs.
UPDATE document SET candidate_id = @to_id, is_main = is_main AND @keep_main::boolean WHERE candidate_id = @from_id RETURNING id;

-- keep_main: the main CV, when it is among them, is it for who they go back to too.
-- name: MoveDocumentsBack :many
UPDATE document SET candidate_id = @to_id, is_main = is_main AND @keep_main::boolean
WHERE candidate_id = @from_id AND id = ANY(@ids::text[]) RETURNING id;

-- name: MoveReferenceFilesNoted :many
SELECT x::text AS id FROM app_move_candidate_reference_files_noted(@from_id::text, @to_id::text, sqlc.narg(only_ids)::text[]) AS x;

-- When each candidate's newest CV they sent came in (not one the app made or
-- one in the bin): Bola's alerts count someone with a CV since a job's first
-- check as new for it (1.218.0).
-- name: NewestCVAddedAt :many
SELECT candidate_id, max(created_at)::timestamptz AS added_at
FROM document
WHERE candidate_id = ANY(@candidate_ids::text[]) AND binned_at IS NULL AND source IN ('original', 'linkedin', 'jobstreet')
GROUP BY candidate_id;

-- When each CV these candidates sent came in, and whether an import brought it (who is worth a call again, 1.278.0).
-- name: CVsAddedAt :many
SELECT candidate_id, created_at, imported FROM document
WHERE candidate_id = ANY(@candidate_ids::text[]) AND binned_at IS NULL AND source IN ('original', 'linkedin', 'jobstreet');

-- Tagging a CV (1.228.0): moved between the candidate's own and formatted,
-- keeping what it was when added the first time it is moved.
-- name: TagDocumentSource :one
UPDATE document SET first_source = coalesce(first_source, source), source = @source, updated_at = now()
WHERE id = @id AND binned_at IS NULL AND source <> 'reference'
RETURNING *;

-- A candidate's main CV: none, then this one (in that order: one at most).
-- name: ClearMainDocument :exec
UPDATE document SET is_main = false, updated_at = now() WHERE candidate_id = @candidate_id AND is_main;

-- auto: by itself, not a person's choice.
-- name: SetMainDocument :one
UPDATE document SET is_main = true, main_auto = @auto::boolean, updated_at = now()
WHERE id = @id AND binned_at IS NULL AND source <> 'reference'
RETURNING *;

-- name: MainCV :one
SELECT id, source FROM document WHERE candidate_id = @candidate_id AND is_main;

-- Whether a CV of a candidate's own becomes their main CV by itself (main_cv.go):
-- it takes the main one's place (leaving: those that go for it), or nothing is
-- before it. A CV they sent is, and one a person made the main CV; for a file
-- that is not a CV they sent (sent false), any other of their own and the main CV.
-- name: BecomesMainCV :one
SELECT (
  EXISTS (SELECT 1 FROM document l WHERE l.candidate_id = @candidate_id AND l.is_main AND l.id = ANY(@leaving::text[]))
  OR NOT EXISTS (
    SELECT 1 FROM document d
    WHERE d.candidate_id = @candidate_id AND d.binned_at IS NULL AND d.source <> 'reference' AND NOT d.id = ANY(@leaving::text[])
      AND (d.source IN ('original', 'jobstreet') OR (d.is_main AND NOT d.main_auto)
           OR (NOT @sent::boolean AND (d.source <> 'formatted' OR d.is_main))))
)::boolean AS becomes;

-- Tagged formatted, a CV that was the main one by itself gives way to those of their own.
-- name: FormattedGivesWay :exec
UPDATE document d SET is_main = false
WHERE d.candidate_id = @candidate_id AND d.is_main AND d.main_auto AND d.source = 'formatted'
  AND EXISTS (SELECT 1 FROM document o WHERE o.candidate_id = @candidate_id AND o.binned_at IS NULL AND o.source NOT IN ('formatted', 'reference'));

-- With no main CV, the only CV of their own is it by itself.
-- name: OnlyCVIsMain :many
UPDATE document d SET is_main = true, main_auto = true
WHERE d.candidate_id = @candidate_id AND NOT d.is_main AND d.binned_at IS NULL AND d.source NOT IN ('formatted', 'reference')
  AND NOT EXISTS (SELECT 1 FROM document o WHERE o.candidate_id = @candidate_id AND o.id <> d.id AND o.binned_at IS NULL
                  AND (o.is_main OR o.source NOT IN ('formatted', 'reference')))
RETURNING d.id, d.file_name;

-- An undone merge: the main CV someone had before it is theirs again, unless one is main now.
-- name: GiveMainBack :exec
UPDATE document d SET is_main = true
WHERE d.id = @id AND d.candidate_id = @candidate_id AND d.binned_at IS NULL AND d.source <> 'reference'
  AND NOT EXISTS (SELECT 1 FROM document m WHERE m.candidate_id = @candidate_id AND m.is_main);

-- A candidate's CVs that may go on a client link (never a reference file nor
-- one in the Bin), newest first, or only one of them, each with its text.
-- name: CVsForClient :many
SELECT id, source, file_name, content_type, status, pdf_status, is_main, created_at,
  coalesce(extracted_text, '')::text AS extracted_text, (extraction_warnings <> '{}')::boolean AS read_in_part, storage_key
FROM document
WHERE candidate_id = @candidate_id AND source <> 'reference' AND binned_at IS NULL
  AND (sqlc.narg(only_id)::text IS NULL OR id = sqlc.narg(only_id)::text)
ORDER BY created_at DESC, id DESC;

-- The contact details read from the CVs a candidate sent, on their profile or
-- not, whatever each is tagged since (first_source). A formatted CV's may be
-- the agency's own.
-- name: ContactsInOwnCVs :many
SELECT DISTINCT coalesce(parsed_profile->'email'->>'value', '')::text AS email,
  coalesce(parsed_profile->'phone'->>'value', '')::text AS phone,
  coalesce(parsed_profile->'linkedinUrl'->>'value', '')::text AS linkedin
FROM document
WHERE candidate_id = @candidate_id AND coalesce(first_source, source) NOT IN ('formatted', 'reference') AND parsed_profile IS NOT NULL;

-- What some CVs are now, by id: those deleted, or in the Bin, are not there.
-- name: CVsStillThere :many
SELECT id, file_name, content_type, created_at, coalesce(pdf_status = 'ready', false)::boolean AS has_pdf
FROM document WHERE id = ANY(@ids::text[]) AND source <> 'reference' AND binned_at IS NULL;

-- The formatted CVs after one, in the order they were made, those in the Bin
-- too when the transaction shows it, each with its text (cvformats:
-- looking through them once for contact details). until: when another by the
-- same name took its place, or it went to the Bin.
-- name: FormattedCVsAfter :many
SELECT d.id, d.candidate_id, d.file_name, d.content_type, coalesce(d.extracted_text, '')::text AS extracted_text, d.size_bytes, d.storage_key, d.pdf_key, d.created_by,
  d.binned_at, d.created_at, coalesce(least(d.binned_at, (
    SELECT min(n.created_at) FROM document n
    WHERE n.candidate_id = d.candidate_id AND n.source = 'formatted' AND n.file_name = d.file_name AND n.created_at > d.created_at
  )), now())::timestamptz AS until
FROM document d WHERE d.source = 'formatted' AND d.id > @after::text ORDER BY d.id LIMIT @max_rows::integer;

-- Some of them by id, the same way, without their text.
-- name: FormattedCVsByID :many
SELECT d.id, d.candidate_id, d.file_name, d.content_type, d.size_bytes, d.storage_key, d.pdf_key, d.created_by,
  d.binned_at, d.created_at, coalesce(least(d.binned_at, (
    SELECT min(n.created_at) FROM document n
    WHERE n.candidate_id = d.candidate_id AND n.source = 'formatted' AND n.file_name = d.file_name AND n.created_at > d.created_at
  )), now())::timestamptz AS until
FROM document d WHERE d.source = 'formatted' AND d.id = ANY(@ids::text[]);

-- One HyPlug made again by itself (without the contact details it showed)
-- keeps the place of the one it replaced: it is no newer than a CV made since.
-- name: SetDocumentMadeAt :exec
UPDATE document SET created_at = @created_at WHERE id = @id;
