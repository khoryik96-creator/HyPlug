package jobadder

// The importer's notes: each note's whole text (its own request, else its
// item in a page of notes), kept exactly as extracted with the archive
// people it is about. A note about no one kept (a company's, a job's) is
// left for a later part of the move.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// notesQuery is each note's newest whole text.
const notesQuery = `
SELECT DISTINCT ON (r.source_id) r.source_id, r.blob_id, r.pointer, o.part, o.sha256, o.bytes
FROM ja_record r
JOIN ja_fetch f ON f.blob_id = r.blob_id
JOIN ja_task t ON t.id = f.task_id
JOIN ja_object o ON o.blob_id = r.blob_id
WHERE r.entity = 'notes'
  AND ((t.route = '` + routeNote + `' AND r.pointer = '')
    OR (t.route IN ('` + routeNotes + `', '` + routeCandidateNotes + `') AND r.pointer ~ '^/items/[0-9]+$'))
ORDER BY r.source_id, (t.route = '` + routeNote + `') DESC, f.id DESC`

// noteLinksQuery is who each note is about: JobAdder's links either way,
// and the candidate whose notes listed it.
const noteLinksQuery = `
SELECT from_id, to_id FROM ja_edge WHERE from_entity = 'notes' AND to_entity = 'candidates' AND from_id = ANY($1)
UNION
SELECT to_id, from_id FROM ja_edge WHERE from_entity = 'candidates' AND to_entity = 'notes' AND to_id = ANY($1)
UNION
SELECT r.source_id, substring(t.path FROM '^/candidates/([^/?]+)/notes')
FROM ja_record r JOIN ja_fetch f ON f.blob_id = r.blob_id JOIN ja_task t ON t.id = f.task_id
WHERE r.entity = 'notes' AND r.source_id = ANY($1) AND t.route = '` + routeCandidateNotes + `'`

// note is one note read for writing.
type note struct {
	jobadderID string
	record     []byte
	sha        string
	read       Note
	about      []string // JobAdder candidate ids
}

func (im *importer) notes(ctx context.Context) error {
	return im.eachBatch(ctx, "ja_notes", notesQuery, func(batch []located) error {
		ids := make([]string, len(batch))
		for i, l := range batch {
			ids[i] = l.sourceID
		}
		about, err := im.noteLinks(ctx, ids)
		if err != nil {
			return err
		}
		notes := make([]note, 0, len(batch))
		for _, l := range batch {
			raw, err := im.read(l)
			if err != nil {
				return err
			}
			sum := sha256.Sum256(raw)
			notes = append(notes, note{jobadderID: l.sourceID, record: raw, sha: hex.EncodeToString(sum[:]), read: ReadNote(raw), about: about[l.sourceID]})
		}
		return im.write(ctx, func(tx pgx.Tx) error { return im.writeNotes(ctx, tx, notes) })
	})
}

// noteLinks is who each of these notes is about (JobAdder candidate ids
// with a whole profile here).
func (im *importer) noteLinks(ctx context.Context, ids []string) (map[string][]string, error) {
	rows, err := im.stage.db.Query(ctx, `SELECT l.from_id, l.to_id FROM (`+noteLinksQuery+`) l(from_id, to_id)
		JOIN ja_profile p ON p.source_id = l.to_id ORDER BY 1, 2`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]string{}
	for rows.Next() {
		var noteID, candidateID string
		if err := rows.Scan(&noteID, &candidateID); err != nil {
			return nil, err
		}
		out[noteID] = append(out[noteID], candidateID)
	}
	return out, rows.Err()
}

func (im *importer) writeNotes(ctx context.Context, tx pgx.Tx, notes []note) error {
	q := store.New(tx)
	ids := make([]string, len(notes))
	var candidates []string
	for i, n := range notes {
		ids[i] = n.jobadderID
		candidates = append(candidates, n.about...)
	}
	people, err := q.JobadderPeopleByJobadderIDs(ctx, candidates)
	if err != nil {
		return err
	}
	person, erased, inHyPlug := make(map[string]string, len(people)), map[string]bool{}, map[string]bool{}
	for _, p := range people {
		if p.ErasedAt != nil { // deleted for good in HyPlug: nothing more is kept about them
			erased[p.JobadderID] = true
			continue
		}
		person[p.JobadderID], inHyPlug[p.JobadderID] = p.ID, p.CandidateID != nil
	}
	rows, err := q.JobadderNotesByJobadderIDs(ctx, ids)
	if err != nil {
		return err
	}
	have := make(map[string]store.JobadderNotesByJobadderIDsRow, len(rows))
	for _, r := range rows {
		have[r.JobadderID] = r
	}
	var added, updated, kept []string
	c := &im.counts.Notes
	for _, n := range notes {
		n.about = slices.DeleteFunc(n.about, func(c string) bool { return erased[c] })
		old, found := have[n.jobadderID]
		if len(n.about) == 0 && !found {
			c.NotAboutPeople++
			continue
		}
		kept = append(kept, n.jobadderID)
		switch {
		case found && old.RecordSha256 == n.sha:
			c.Unchanged++
		case found:
			c.Updated++
		default:
			c.Added++
		}
		// A dry run keeps those of people in HyPlug until it is rolled back: later looks at them.
		if im.opts.DryRun && !slices.ContainsFunc(n.about, func(c string) bool { return inHyPlug[c] }) {
			continue
		}
		id := old.ID
		switch {
		case !found:
			id, err = q.InsertJobadderNote(ctx, store.InsertJobadderNoteParams{JobadderID: n.jobadderID, Record: string(n.record), RecordSha256: n.sha,
				Kind: n.read.Kind, Subject: n.read.Subject, Body: n.read.Body, Author: n.read.Author, NotedAt: n.read.At, ImportID: im.run})
			if err != nil {
				return fmt.Errorf("keeping note %s: %w", n.jobadderID, err)
			}
			added = append(added, id)
		case old.RecordSha256 != n.sha:
			if err := q.UpdateJobadderNote(ctx, store.UpdateJobadderNoteParams{ID: id, Record: string(n.record), RecordSha256: n.sha,
				Kind: n.read.Kind, Subject: n.read.Subject, Body: n.read.Body, Author: n.read.Author, NotedAt: n.read.At, ImportID: im.run}); err != nil {
				return err
			}
			updated = append(updated, id)
		}
		for _, candidate := range n.about {
			if person[candidate] == "" {
				continue
			}
			if _, err := q.LinkJobadderNotePerson(ctx, store.LinkJobadderNotePersonParams{NoteID: id, PersonID: person[candidate]}); err != nil {
				return err
			}
		}
	}
	if _, err := im.stage.db.Exec(ctx, `INSERT INTO ja_note_kept SELECT unnest($1::text[]) ON CONFLICT DO NOTHING`, kept); err != nil {
		return err
	}
	if len(added)+len(updated) == 0 {
		return nil
	}
	return im.s.audit(ctx, tx, "jobadder.notes_imported", "jobadder_import", im.run,
		map[string]any{"added": added, "updated": updated})
}
