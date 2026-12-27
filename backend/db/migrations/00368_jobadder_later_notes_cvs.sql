-- jobadder module: what JobAdder still sends of people already brought in.
--
-- jobadder_note_person.live_at: when the note was put on the candidate this
--   person became. NULL on someone brought in: the note came since, and the
--   next import puts it there.
-- jobadder_file.placed_at, document_id (00362, so far a company's files):
--   also a résumé of someone brought in: when it was offered to their
--   profile, and the CV it became there (NULL: no room, or not taken).
--
-- Everyone brought in before this has what the archive held of them then. A
-- note's id says when it was first kept (imported_at moves when it changes).
--
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_note_person ADD COLUMN live_at timestamptz;

UPDATE jobadder_note_person l SET live_at = p.brought_at
FROM jobadder_person p
WHERE p.tenant_id = l.tenant_id AND p.id = l.person_id AND p.candidate_id IS NOT NULL AND p.brought_at IS NOT NULL
  AND substr(split_part(l.note_id, '_', 2), 1, 10) COLLATE "C" <= substr(split_part(new_id_at('jan', p.brought_at), '_', 2), 1, 10) COLLATE "C";

UPDATE jobadder_file f SET placed_at = p.brought_at,
  document_id = (SELECT d.id FROM document d
    WHERE d.tenant_id = f.tenant_id AND d.candidate_id = p.candidate_id AND d.sha256 = f.sha256 AND d.imported
    ORDER BY d.created_at LIMIT 1)
FROM jobadder_person p
WHERE p.tenant_id = f.tenant_id AND p.id = f.person_id AND p.candidate_id IS NOT NULL
  AND f.is_resume AND f.imported_at <= p.brought_at;

-- +goose Down
UPDATE jobadder_file SET document_id = NULL, placed_at = NULL WHERE person_id IS NOT NULL;
ALTER TABLE jobadder_note_person DROP COLUMN IF EXISTS live_at;
