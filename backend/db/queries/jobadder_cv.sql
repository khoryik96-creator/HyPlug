-- The archive's CV check (1.206.0), owned by the jobadder module: each
-- archive person's newest résumé read with HyPlug's CV reader before they
-- are brought in, and each field sorted against JobAdder's. Run inside a
-- tenant-scoped transaction.

-- A page of the people still in the archive (after @after, by id) with
-- their own files (not their notes'), and what was read of them.
-- name: JobadderPeopleToRead :many
SELECT p.id AS person_id, f.id AS file_id, f.file_name, f.content_type, f.size_bytes, f.storage_key, f.meta,
       r.file_id AS read_file_id, r.status AS read_status, r.queued_at AS read_queued_at
FROM jobadder_person p
LEFT JOIN jobadder_file f ON f.person_id = p.id AND f.note_id IS NULL
LEFT JOIN jobadder_cv_reading r ON r.person_id = p.id
WHERE p.id IN (SELECT q.id FROM jobadder_person q WHERE q.candidate_id IS NULL AND q.erased_at IS NULL AND q.id > @after::text
               ORDER BY q.id LIMIT @people)
ORDER BY p.id, f.id;

-- Those the paid AI may read, the most recently active in JobAdder first:
-- everyone still in the archive with a résumé of their own (no larger than
-- HyPlug takes) that it has not read.
-- name: JobadderPeopleForAI :many
SELECT p.id FROM jobadder_person p LEFT JOIN jobadder_cv_reading r ON r.person_id = p.id
WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND (r.person_id IS NULL OR r.ai_answers = '[]'::jsonb)
  AND EXISTS (SELECT 1 FROM jobadder_file f WHERE f.person_id = p.id AND f.note_id IS NULL AND f.is_resume AND f.size_bytes <= @max_bytes::bigint)
ORDER BY p.last_active_at DESC NULLS LAST, p.id;

-- JobadderPeopleToRead for these people.
-- name: JobadderPeopleToReadOf :many
SELECT p.id AS person_id, f.id AS file_id, f.file_name, f.content_type, f.size_bytes, f.storage_key, f.meta,
       r.file_id AS read_file_id, r.status AS read_status, r.queued_at AS read_queued_at
FROM jobadder_person p
LEFT JOIN jobadder_file f ON f.person_id = p.id AND f.note_id IS NULL
LEFT JOIN jobadder_cv_reading r ON r.person_id = p.id
WHERE p.id = ANY(@people::text[]) AND p.candidate_id IS NULL AND p.erased_at IS NULL
ORDER BY p.last_active_at DESC NULLS LAST, p.id, f.id;

-- Read again from the start, as a new run (the text and the AI's answers
-- for it kept until the new text is in; what the last run read is not).
-- ai_budget_id: the budget the AI may read it from (null: the free rules).
-- name: StartJobadderCvReading :exec
INSERT INTO jobadder_cv_reading (person_id, tenant_id, file_id, status, run_key, requested_by, ai_budget_id)
VALUES (@person_id, app_current_tenant(), @file_id, @status, @run_key, sqlc.narg(requested_by), sqlc.narg(ai_budget_id))
ON CONFLICT (person_id) DO UPDATE SET file_id = excluded.file_id, status = excluded.status, run_key = excluded.run_key,
  requested_by = excluded.requested_by, profile = NULL, reader = NULL, error = NULL, queued_at = now(), read_at = NULL,
  ai_budget_id = excluded.ai_budget_id, ai_tokens_held = 0;

-- name: GetJobadderCvReading :one
SELECT r.*, f.file_name, f.meta FROM jobadder_cv_reading r JOIN jobadder_file f ON f.id = r.file_id WHERE r.person_id = @person_id;

-- The text taken out of the résumé, to read it next.
-- name: SaveJobadderCvText :exec
-- The AI's answers were for the text before: they go when it changed.
UPDATE jobadder_cv_reading SET text = @text, text_sha256 = @text_sha256, status = 'reading', error = NULL,
  ai_answers = CASE WHEN text_sha256 IS DISTINCT FROM @text_sha256 THEN '[]'::jsonb ELSE ai_answers END
WHERE person_id = @person_id;

-- What was read (grounded in the text), with the AI's answers it used
-- (none given: those kept for the same text stay).
-- name: SaveJobadderCvProfile :exec
UPDATE jobadder_cv_reading SET profile = @profile, reader = @reader, status = 'read', error = NULL, read_at = now(),
  ai_answers = coalesce(sqlc.narg(ai_answers)::jsonb, ai_answers)
WHERE person_id = @person_id;

-- name: FailJobadderCvReading :exec
UPDATE jobadder_cv_reading SET status = 'failed', error = @error, read_at = now() WHERE person_id = @person_id;

-- The person a reading is about, as JobAdder has them (the sort compares
-- with these; their record gives the location).
-- name: JobadderPersonForCheck :one
SELECT id, jobadder_id, record, first_name, last_name, email, phone, mobile, current_title, current_employer, last_active_at,
       candidate_id
FROM jobadder_person WHERE id = @id AND erased_at IS NULL;

-- name: JobadderCvFixesOf :many
SELECT * FROM jobadder_cv_fix WHERE person_id = @person_id ORDER BY field;

-- name: DeleteJobadderCvFixesOf :exec
DELETE FROM jobadder_cv_fix WHERE person_id = @person_id;

-- name: InsertJobadderCvFix :exec
INSERT INTO jobadder_cv_fix (tenant_id, person_id, field, kind, reason, jobadder_value, cv_value, state, decided_by, decided_at)
VALUES (app_current_tenant(), @person_id, @field, @kind, @reason, sqlc.narg(jobadder_value), @cv_value, @state,
  sqlc.narg(decided_by), sqlc.narg(decided_at));

-- A newer extraction changed these people's fields: what was read of them,
-- to sort it again against the new fields.
-- name: JobadderCvReadingsOf :many
SELECT r.person_id, r.profile, f.meta FROM jobadder_cv_reading r JOIN jobadder_file f ON f.id = r.file_id
WHERE r.person_id = ANY(@person_ids::text[]) AND r.status = 'read' AND r.profile IS NOT NULL;

-- name: DeleteJobadderCvFixesOfPeople :exec
DELETE FROM jobadder_cv_fix WHERE person_id = ANY(@person_ids::text[]);

-- How far the check is: people still in the archive, those with a résumé of
-- their own it can read (no larger than HyPlug takes), and their readings by
-- status.
-- name: JobadderCvCounts :one
SELECT
  (SELECT count(*) FROM jobadder_person p WHERE p.candidate_id IS NULL AND p.erased_at IS NULL)::int AS people,
  (SELECT count(*) FROM jobadder_person p WHERE p.candidate_id IS NULL AND p.erased_at IS NULL
     AND EXISTS (SELECT 1 FROM jobadder_file f WHERE f.person_id = p.id AND f.note_id IS NULL AND f.is_resume
       AND f.size_bytes <= @max_bytes::bigint))::int AS with_resume,
  (SELECT count(*) FROM jobadder_cv_reading r JOIN jobadder_person p ON p.id = r.person_id
     WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND r.status = 'read')::int AS read,
  (SELECT count(*) FROM jobadder_cv_reading r JOIN jobadder_person p ON p.id = r.person_id
     WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND r.status IN ('extracting', 'reading'))::int AS reading,
  (SELECT count(*) FROM jobadder_cv_reading r JOIN jobadder_person p ON p.id = r.person_id
     WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND r.status = 'failed')::int AS failed;

-- name: JobadderCvGroups :many
SELECT f.field, f.kind, f.state, count(*)::int AS people
FROM jobadder_cv_fix f JOIN jobadder_person p ON p.id = f.person_id
WHERE p.candidate_id IS NULL AND p.erased_at IS NULL
GROUP BY f.field, f.kind, f.state
ORDER BY f.field, f.kind, f.state;

-- One group's people, a page at a time (by person).
-- name: JobadderCvFixRows :many
SELECT f.*, p.jobadder_id, p.first_name, p.last_name
FROM jobadder_cv_fix f JOIN jobadder_person p ON p.id = f.person_id
WHERE p.candidate_id IS NULL AND p.erased_at IS NULL
  AND f.field = @field AND f.kind = @kind AND f.state = @state AND f.person_id > @after::text
ORDER BY f.person_id
LIMIT @row_limit;

-- Accept or skip: these people of the group (all of it when person_ids is
-- null), only while they are in the archive.
-- name: DecideJobadderCvFixes :many
UPDATE jobadder_cv_fix f SET state = @to_state, decided_by = @decided_by, decided_at = now()
FROM jobadder_person p
WHERE p.id = f.person_id AND p.candidate_id IS NULL AND p.erased_at IS NULL
  AND f.field = @field AND f.kind = @kind AND f.state = @state AND f.state <> @to_state
  AND (sqlc.narg(person_ids)::text[] IS NULL OR f.person_id = ANY(sqlc.narg(person_ids)::text[]))
RETURNING f.person_id;

-- What Bring into HyPlug uses instead of JobAdder's values.
-- name: AcceptedJobadderCvFixes :many
SELECT field, cv_value FROM jobadder_cv_fix WHERE person_id = @person_id AND state = 'accepted';

-- A name the CV reader read that an owner or admin skipped (the CV's was
-- wrong), with the reader that read it: kept as a correction of that
-- reading once the résumé is a CV in HyPlug.
-- name: SkippedJobadderCvName :one
SELECT f.decided_by, r.reader, r.file_id FROM jobadder_cv_fix f JOIN jobadder_cv_reading r ON r.person_id = f.person_id
WHERE f.person_id = @person_id AND f.field = 'name' AND f.kind = 'fix' AND f.state = 'skipped' AND f.decided_by IS NOT NULL
  AND r.status = 'read' AND r.reader IS NOT NULL;

-- The name, email and phone Bring into HyPlug will use for these people
-- (accepted from their CV): who they already are in HyPlug is checked
-- with them, as their bring-in will be.
-- name: AcceptedJobadderCvContacts :many
SELECT person_id, field, cv_value FROM jobadder_cv_fix
WHERE person_id = ANY(@person_ids::text[]) AND state = 'accepted' AND field IN ('name', 'email', 'phone');

-- Which of a person's files is their résumé here, with its text and what the
-- AI answered about it (paid for already): given back when they are brought in.
-- name: JobadderCvAnswersOf :one
SELECT file_id, coalesce(text_sha256, '')::text AS text_sha256, ai_answers FROM jobadder_cv_reading
WHERE person_id = @person_id;

-- The candidate's CV it became: what the AI still answers about it goes there.
-- name: SetJobadderCvDocument :exec
UPDATE jobadder_cv_reading SET document_id = @document_id WHERE person_id = @person_id AND file_id = @file_id;

-- Bringing a person in and saving what was read of them wait for each other,
-- so an answer paid for is either there to bring in, or knows their CV.
-- name: HoldJobadderPerson :exec
SELECT id FROM jobadder_person WHERE id = @id FOR KEY SHARE;

-- The AI budget of a reading of the archive (1.254.15).
-- name: InsertJobadderCvAIBudget :one
INSERT INTO jobadder_cv_ai_budget (tenant_id, cvs, tokens, requested_by)
VALUES (app_current_tenant(), @cvs, @tokens, sqlc.narg(requested_by)) RETURNING id;

-- Fewer were found to read than asked for: the budget is theirs only.
-- name: SetJobadderCvAIBudget :exec
UPDATE jobadder_cv_ai_budget SET cvs = @cvs, tokens = @tokens WHERE id = @id;

-- name: DeleteJobadderCvAIBudget :exec
DELETE FROM jobadder_cv_ai_budget WHERE id = @id;

-- The last budget given, and how far it is.
-- name: LastJobadderCvAIBudget :one
SELECT b.cvs, b.tokens, b.tokens_used, b.created_at,
  (SELECT count(*) FROM jobadder_cv_reading r WHERE r.ai_budget_id = b.id AND r.status = 'read' AND r.ai_answers <> '[]'::jsonb)::int AS read,
  (SELECT count(*) FROM jobadder_cv_reading r WHERE r.ai_budget_id = b.id AND r.status IN ('extracting', 'reading'))::int AS waiting
FROM jobadder_cv_ai_budget b ORDER BY b.created_at DESC, b.id DESC LIMIT 1;

-- What budgets still being read have left: spoken for (also one just given,
-- whose résumés are being queued). One may wait for days behind the rest of
-- the archive; a reading queued a week ago (cvLinkTTL) is stuck, and holds
-- nothing up.
-- name: JobadderCvAIPromised :one
SELECT coalesce(sum(greatest(b.tokens - b.tokens_used, 0)), 0)::bigint FROM jobadder_cv_ai_budget b
WHERE EXISTS (SELECT 1 FROM jobadder_cv_reading r WHERE r.ai_budget_id = b.id AND r.status IN ('extracting', 'reading')
              AND r.queued_at > now() - interval '7 days')
  OR (b.created_at > now() - interval '5 minutes' AND NOT EXISTS (SELECT 1 FROM jobadder_cv_reading r WHERE r.ai_budget_id = b.id));

-- A reading's result is in: what it spent, in place of what it held.
-- name: SettleJobadderCvAI :exec
WITH held AS (
  UPDATE jobadder_cv_ai_budget b SET tokens_used = greatest(b.tokens_used - r.ai_tokens_held + @spent::bigint, 0)
  FROM jobadder_cv_reading r WHERE r.person_id = @person_id AND r.ai_budget_id = b.id RETURNING b.id)
UPDATE jobadder_cv_reading c SET ai_tokens_held = 0 WHERE c.person_id = @person_id AND EXISTS (SELECT 1 FROM held);

-- The people the AI has not read, and how long their résumés are (of those
-- whose text is known: a sample).
-- name: JobadderCvAINeed :one
SELECT
  (SELECT count(*) FROM jobadder_person p LEFT JOIN jobadder_cv_reading r ON r.person_id = p.id
     WHERE p.candidate_id IS NULL AND p.erased_at IS NULL AND (r.person_id IS NULL OR r.ai_answers = '[]'::jsonb)
       AND EXISTS (SELECT 1 FROM jobadder_file f WHERE f.person_id = p.id AND f.note_id IS NULL AND f.is_resume
         AND f.size_bytes <= @max_bytes::bigint))::int AS people,
  (SELECT coalesce(avg(length(t.text)), 0) FROM (SELECT text FROM jobadder_cv_reading WHERE text IS NOT NULL LIMIT 500) t)::int AS text_length;
