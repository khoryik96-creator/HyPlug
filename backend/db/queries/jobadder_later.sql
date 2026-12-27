-- What JobAdder sent of people since they were brought into HyPlug: given to
-- the candidates they became by the import that brings it (bring_later.go).

-- The candidates with a note or a résumé in the archive that is not on them
-- yet, asked once: joined whole, not looked up person by person.
-- name: JobadderCandidatesWithMore :many
SELECT p.candidate_id::text FROM jobadder_person p
WHERE p.candidate_id IS NOT NULL AND p.erased_at IS NULL AND p.id IN (
  SELECT l.person_id FROM jobadder_note_person l WHERE l.live_at IS NULL
  UNION ALL SELECT f.person_id FROM jobadder_file f WHERE f.person_id IS NOT NULL AND f.is_resume AND f.placed_at IS NULL)
GROUP BY 1 ORDER BY 1;

-- The JobAdder records a candidate was brought in from, held until the
-- transaction ends.
-- name: LockJobadderPeopleOfCandidate :many
SELECT * FROM jobadder_person WHERE candidate_id = @candidate_id::text AND erased_at IS NULL ORDER BY id FOR UPDATE;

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

-- Which of these notes are on a candidate already: one about two of their
-- records is there once, whichever of the two was brought in first.
-- name: JobadderNotesOnCandidate :many
SELECT DISTINCT l.note_id FROM jobadder_note_person l JOIN jobadder_person p ON p.id = l.person_id
WHERE p.candidate_id = @candidate_id::text AND l.live_at IS NOT NULL AND l.note_id = ANY(@note_ids::text[]);

-- The CVs a candidate has from JobAdder's archive (some may be deleted since).
-- name: JobadderDocumentsOfCandidate :many
SELECT DISTINCT f.document_id::text FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
WHERE p.candidate_id = @candidate_id::text AND f.document_id IS NOT NULL;

-- name: SetJobadderNotesLive :exec
UPDATE jobadder_note_person SET live_at = now()
WHERE person_id = @person_id AND note_id = ANY(@note_ids::text[]) AND live_at IS NULL;
