-- What JobAdder sent of people since they were brought into HyPlug: given to
-- the candidates they became by the import that brings it (bring_later.go).

-- The candidates with a note or a résumé in the archive that is not on them
-- yet, or brought in before what else HyPlug has a place for came with them
-- (extras_at), asked once: joined whole, not looked up person by person.
-- name: JobadderCandidatesWithMore :many
SELECT p.candidate_id::text FROM jobadder_person p
WHERE p.candidate_id IS NOT NULL AND p.erased_at IS NULL AND p.id IN (
  SELECT l.person_id FROM jobadder_note_person l WHERE l.live_at IS NULL
  UNION ALL SELECT f.person_id FROM jobadder_file f WHERE f.person_id IS NOT NULL AND f.is_resume AND f.placed_at IS NULL
  UNION ALL SELECT b.id FROM jobadder_person b WHERE b.candidate_id IS NOT NULL AND b.extras_at IS NULL)
GROUP BY 1 ORDER BY 1;

-- The JobAdder records a candidate was brought in from, held until the
-- transaction ends.
-- name: LockJobadderPeopleOfCandidate :many
SELECT * FROM jobadder_person WHERE candidate_id = @candidate_id::text AND erased_at IS NULL ORDER BY id FOR UPDATE;

-- name: SetJobadderExtrasGiven :exec
UPDATE jobadder_person SET extras_at = now() WHERE id = ANY(@ids::text[]);

-- A person's notes not on their candidate yet, newest first.
-- name: JobadderLaterNotes :many
SELECT n.id, n.jobadder_id, n.kind, n.subject, n.body, n.author, n.noted_at
FROM jobadder_note n JOIN jobadder_note_person l ON l.note_id = n.id
WHERE l.person_id = @person_id AND l.live_at IS NULL
ORDER BY n.noted_at DESC NULLS LAST, n.id DESC;

-- A person's résumés not offered to their profile yet, and those notes' files.
-- name: JobadderLaterFiles :many
SELECT f.id, f.person_id, f.note_id, f.file_name, f.content_type, f.size_bytes, f.meta, f.storage_key, f.imported_at
FROM jobadder_file f
WHERE f.id IN (SELECT o.id FROM jobadder_file o WHERE o.person_id = @person_id::text AND o.is_resume AND o.placed_at IS NULL
  UNION ALL SELECT o.id FROM jobadder_note_person l JOIN jobadder_file o ON o.note_id = l.note_id
    WHERE l.person_id = @person_id::text AND l.live_at IS NULL)
ORDER BY f.person_id IS NULL, f.file_name, f.id;

-- Which of these notes are on a candidate already, and the notes each is
-- there: one about two of their records is there once, whichever of the two
-- was brought in first.
-- name: JobadderNotesOnCandidate :many
SELECT DISTINCT ON (l.note_id) l.note_id, l.live_notes FROM jobadder_note_person l JOIN jobadder_person p ON p.id = l.person_id
WHERE p.candidate_id = @candidate_id::text AND l.live_at IS NOT NULL AND l.note_id = ANY(@note_ids::text[])
ORDER BY l.note_id, cardinality(l.live_notes) DESC;

-- A candidate's CVs that JobAdder has too (some may be deleted since), once for
-- each time it has that very file: what it says of it then (its date), and
-- whether the archive made the CV, or they had it already.
-- name: JobadderDocumentsOfCandidate :many
SELECT f.document_id::text AS id, f.meta, f.made_document FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
WHERE p.candidate_id = @candidate_id::text AND f.document_id IS NOT NULL
ORDER BY f.id;

-- written: the notes each became on the candidate, by its id. live_at and
-- placed_at are the clock's, not the transaction's start: one that waited for
-- a merge to end put them there after it.
-- name: SetJobadderNotesLive :exec
UPDATE jobadder_note_person SET live_at = clock_timestamp(),
  live_notes = ARRAY(SELECT jsonb_array_elements_text(@written::jsonb -> note_id))
WHERE person_id = @person_id AND note_id = ANY(@note_ids::text[]) AND live_at IS NULL;

-- name: SetJobadderResumePlaced :exec
UPDATE jobadder_file SET placed_at = clock_timestamp(), document_id = sqlc.narg(document_id), made_document = @made_document,
  replaced_document = sqlc.narg(replaced_document) WHERE id = @id;

-- An undone merge (follow.go): what the records that went back to the
-- duplicate had given to the candidate kept since the merge.

-- name: JobadderClock :one
SELECT clock_timestamp()::timestamptz AS at;

-- stays: also about a record of the candidate kept, or on the duplicate from
-- before the merge.
-- name: JobadderNotesGivenSince :many
SELECT l.person_id, l.note_id, l.live_notes, EXISTS (
    SELECT 1 FROM jobadder_note_person o JOIN jobadder_person p ON p.id = o.person_id
    WHERE o.note_id = l.note_id AND o.live_at IS NOT NULL
      AND (p.candidate_id = @kept_id::text OR (p.id = ANY(@people::text[]) AND o.live_at <= greatest(@since::timestamptz, p.brought_at)))) AS stays
FROM jobadder_note_person l JOIN jobadder_person r ON r.id = l.person_id
WHERE l.person_id = ANY(@people::text[]) AND l.live_at > greatest(@since::timestamptz, r.brought_at);

-- moves: made from this file, and of no record of the candidate kept.
-- name: JobadderResumesGivenSince :many
SELECT f.id, coalesce(f.document_id, '')::text AS document_id, (f.made_document AND NOT EXISTS (
    SELECT 1 FROM jobadder_file o JOIN jobadder_person p ON p.id = o.person_id
    WHERE o.document_id = f.document_id AND p.candidate_id = @kept_id::text))::boolean AS moves
FROM jobadder_file f JOIN jobadder_person r ON r.id = f.person_id
WHERE f.person_id = ANY(@people::text[]) AND f.placed_at > greatest(@since::timestamptz, r.brought_at);

-- The CVs given since to either of the two, the last first: whose each file is
-- now, whether its CV is one the archive made (from this file, or the same of
-- another record), and the one that went to the Bin for it.
-- name: JobadderCVsGivenSince :many
SELECT f.id AS file_id, f.document_id::text AS document_id, p.candidate_id::text AS candidate_id,
  EXISTS (SELECT 1 FROM jobadder_file o WHERE o.document_id = f.document_id AND o.made_document) AS made,
  coalesce(f.replaced_document, '')::text AS replaced
FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
WHERE p.candidate_id = ANY(@candidate_ids::text[]) AND f.document_id IS NOT NULL AND f.placed_at > greatest(@since::timestamptz, p.brought_at)
ORDER BY f.placed_at DESC;

-- The CVs made since from the files of some records, for whoever has them now.
-- name: JobadderCVsMadeSince :many
SELECT f.document_id::text FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
WHERE f.person_id = ANY(@people::text[]) AND f.document_id IS NOT NULL AND f.made_document AND f.placed_at > greatest(@since::timestamptz, p.brought_at)
ORDER BY f.placed_at DESC;

-- A note of the kept one's that was only marked since, as the duplicate had
-- brought it into the merge: it went back with them, and the next import gives
-- the kept one theirs.
-- name: ForgetJobadderNotesGoneBack :exec
UPDATE jobadder_note_person l SET live_at = NULL, live_notes = '{}' FROM jobadder_person r
WHERE r.id = l.person_id AND r.candidate_id = @kept_id::text AND l.live_at > greatest(@since::timestamptz, r.brought_at)
  AND EXISTS (SELECT 1 FROM jobadder_note_person o JOIN jobadder_person p ON p.id = o.person_id
    WHERE o.note_id = l.note_id AND p.id = ANY(@people::text[]) AND o.live_at <= greatest(@since::timestamptz, p.brought_at))
  AND NOT EXISTS (SELECT 1 FROM jobadder_note_person o JOIN jobadder_person p ON p.id = o.person_id
    WHERE o.note_id = l.note_id AND p.candidate_id = @kept_id::text AND o.live_at <= greatest(@since::timestamptz, p.brought_at));

-- A CV that stays with the kept one is still the archive's, though the file it
-- was made from went back: theirs of the same says so from now on.
-- name: KeepJobadderResumesMade :exec
UPDATE jobadder_file o SET made_document = true FROM jobadder_file f, jobadder_person p
WHERE f.id = ANY(@ids::text[]) AND f.made_document AND o.document_id = f.document_id AND o.id <> f.id
  AND p.id = o.person_id AND p.candidate_id = @kept_id::text;

-- Not on them any more: the next import gives them theirs.
-- name: ForgetJobadderNoteLive :exec
UPDATE jobadder_note_person SET live_at = NULL, live_notes = '{}' WHERE person_id = @person_id AND note_id = @note_id;

-- name: ForgetJobadderResumesPlaced :exec
UPDATE jobadder_file SET placed_at = NULL, document_id = NULL, made_document = false, replaced_document = NULL WHERE id = ANY(@ids::text[]);

-- The files a CV is, with whose each is and when it was given: later, not with
-- them when they were brought in.
-- name: JobadderFilesOfCV :many
SELECT f.person_id::text AS person_id, f.made_document, f.placed_at::timestamptz AS placed_at, coalesce(f.placed_at > p.brought_at, false)::boolean AS later
FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
WHERE f.document_id = @document_id::text AND f.placed_at IS NOT NULL;
