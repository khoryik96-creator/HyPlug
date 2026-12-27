-- jobadder module: what JobAdder still sends of people already brought in.
--
-- jobadder_note_person.live_at: when the note was put on the candidate this
--   person became. NULL on someone brought in: the note came since, and the
--   next import puts it there. live_notes: the notes it is there (none for
--   one put there before this: not known).
-- jobadder_file.placed_at, document_id (00362, so far a company's files):
--   also a résumé of someone brought in: when it was offered to their
--   profile, and the CV it became there (NULL: no room, or not taken).
-- jobadder_file.made_document: that CV was made from this file (false: the
--   candidate had that very file already, from someone in HyPlug say): only
--   such a one gives its place to a newer one from JobAdder.
-- jobadder_file.replaced_document: the CV that went to the Bin for that one (a
--   full profile), put back when an undone merge makes room again.
--
-- Everyone brought in before this has what the archive held of them then. A
-- note's id says when it was first kept (imported_at moves when it changes).
-- Not one linked to them later on in JobAdder: that one is not among their
-- notes (none of its date or text is; of its subject, when it has no text) and
-- comes with the next import, unless a note brought in with them was deleted
-- since: it may be that one. One with neither text nor subject says nothing.
-- One JobAdder gave no date (or one still to come) was dated the day they were
-- brought in, and is told by that when either side was reworded.
-- A CV was made when they were brought in when the log says so: at the very
-- moment (now(), the transaction's) of brought_at.
--
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE jobadder_note_person ADD COLUMN live_at timestamptz, ADD COLUMN live_notes text[] NOT NULL DEFAULT '{}';
ALTER TABLE jobadder_file ADD COLUMN made_document boolean NOT NULL DEFAULT false, ADD COLUMN replaced_document text;
CREATE INDEX jobadder_file_document_idx ON jobadder_file (tenant_id, document_id) WHERE document_id IS NOT NULL;

UPDATE jobadder_note_person l SET live_at = p.brought_at
FROM jobadder_person p, jobadder_note n, LATERAL (SELECT coalesce(
  nullif(btrim(n.body, E' \t\r\n\u00a0'), ''), nullif(btrim(n.subject, E' \t\r\n\u00a0'), '')) AS words) said
WHERE p.tenant_id = l.tenant_id AND p.id = l.person_id AND p.candidate_id IS NOT NULL AND p.brought_at IS NOT NULL
  AND n.tenant_id = l.tenant_id AND n.id = l.note_id
  AND substr(split_part(l.note_id, '_', 2), 1, 10) COLLATE "C" <= substr(split_part(new_id_at('jan', p.brought_at), '_', 2), 1, 10) COLLATE "C"
  AND (said.words IS NULL
    OR EXISTS (SELECT 1 FROM note v WHERE v.tenant_id = l.tenant_id AND v.subject_type = 'candidate' AND v.subject_id = p.candidate_id
      AND (v.imported_from = 'jobadder' OR v.body LIKE 'From JobAdder%')
      AND (v.created_at = least(n.noted_at, p.brought_at) OR strpos(v.body, left(said.words, 200)) > 0))
    OR EXISTS (SELECT 1 FROM audit_log a WHERE a.tenant_id = l.tenant_id AND a.action = 'note.created' AND a.created_at = p.brought_at
      AND a.changes ->> 'importedFrom' = 'jobadder' AND NOT EXISTS (SELECT 1 FROM note v WHERE v.id = a.changes ->> 'noteId')));

UPDATE jobadder_file f SET placed_at = p.brought_at,
  document_id = (SELECT d.id FROM document d
    WHERE d.tenant_id = f.tenant_id AND d.candidate_id = p.candidate_id AND d.sha256 = f.sha256
    ORDER BY d.created_at LIMIT 1)
FROM jobadder_person p
WHERE p.tenant_id = f.tenant_id AND p.id = f.person_id AND p.candidate_id IS NOT NULL
  AND f.is_resume AND f.imported_at <= p.brought_at;

UPDATE jobadder_file f SET made_document = true
FROM jobadder_person p
WHERE p.tenant_id = f.tenant_id AND p.id = f.person_id AND f.document_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM audit_log a WHERE a.tenant_id = f.tenant_id AND a.entity_type = 'document' AND a.entity_id = f.document_id
    AND a.action = 'document.uploaded' AND a.created_at = p.brought_at);

-- +goose Down
UPDATE jobadder_file SET document_id = NULL, placed_at = NULL WHERE person_id IS NOT NULL;
DROP INDEX IF EXISTS jobadder_file_document_idx;
ALTER TABLE jobadder_file DROP COLUMN IF EXISTS made_document, DROP COLUMN IF EXISTS replaced_document;
ALTER TABLE jobadder_note_person DROP COLUMN IF EXISTS live_notes, DROP COLUMN IF EXISTS live_at;
