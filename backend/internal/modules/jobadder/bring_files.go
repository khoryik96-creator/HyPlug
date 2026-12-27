package jobadder

// Bring into HyPlug (bring.go): the archive's notes and résumés of someone,
// from each of their records.

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// bringNotes writes each archive note as the candidate's notes (one, or
// several when its text is longer than a note holds); one about two of their
// records once, also when the other was brought in before.
func (s *Service) bringNotes(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []*record) error {
	written, err := notesOn(ctx, tx, p.TenantID, candidateID, records)
	if err != nil {
		return err
	}
	for _, r := range records {
		attached := map[string]int{}
		for _, f := range r.files {
			if f.NoteID != nil {
				attached[*f.NoteID]++
			}
		}
		for _, n := range slices.Backward(r.notes) { // oldest first, as they were written
			if written[n.ID] {
				continue
			}
			written[n.ID] = true
			for part, body := range LiveNotes(Note{Kind: n.Kind, Subject: n.Subject, Body: n.Body, Author: n.Author, At: n.NotedAt}, attached[n.ID]) {
				if _, err := s.deps.Notes.ImportNote(ctx, tx, p, "candidate", candidateID, body, "jobadder", PartWritten(n.NotedAt, part)); err != nil {
					return err
				}
			}
			r.notesAdded++
		}
	}
	return nil
}

// notesOn are the records' notes that are on the candidate already.
func notesOn(ctx context.Context, tx pgx.Tx, tenantID, candidateID string, records []*record) (map[string]bool, error) {
	on := map[string]bool{}
	var ids []string
	for _, r := range records {
		ids = append(ids, r.noteIDs()...)
	}
	if len(ids) == 0 {
		return on, nil
	}
	return on, database.AsSystem(ctx, tx, tenantID, func() error {
		there, err := store.New(tx).JobadderNotesOnCandidate(ctx, store.JobadderNotesOnCandidateParams{CandidateID: candidateID, NoteIds: ids})
		for _, id := range there {
			on[id] = true
		}
		return err
	})
}

func (r *record) noteIDs() []string {
	ids := make([]string, len(r.notes))
	for i, n := range r.notes {
		ids[i] = n.ID
	}
	return ids
}

// given marks what the records had for their candidate as given: their notes,
// and the files offered to the profile with the CV each became. What comes
// later is not marked, and is given by the import that brings it
// (bring_later.go).
func given(ctx context.Context, tx pgx.Tx, tenantID string, records []*record) error {
	return database.AsSystem(ctx, tx, tenantID, func() error {
		q := store.New(tx)
		for _, r := range records {
			if ids := r.noteIDs(); len(ids) > 0 {
				if err := q.SetJobadderNotesLive(ctx, store.SetJobadderNotesLiveParams{PersonID: r.ID, NoteIds: ids}); err != nil {
					return err
				}
			}
			for _, id := range r.offered {
				if err := q.SetJobadderFilePlaced(ctx, store.SetJobadderFilePlacedParams{ID: id, DocumentID: opt(r.docs[id])}); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// cvsHow is how bringFiles gives someone their résumés.
type cvsHow struct {
	waited bool // CVIn's
	// later: they are in HyPlug already (bring_later.go), and over are the
	// CVs they have from the archive (CVIn's). A file gone from the file
	// store is then passed over: it would keep the others from them for good.
	later bool
	over  []string
	dry   bool // counts what would come (its files are not in the file store)
}

// ownFile is a file of one of the person's records.
type ownFile struct {
	store.JobadderPersonFilesRow
	of *record
}

// bringFiles keeps the person's résumés as the candidate's CVs, the newest
// first while the profile has room, each in the place its date in JobAdder
// gives it among theirs (1.262.0: before, the first by file name, each the
// newest of all once added); the rest stay on the archive page. The free
// rules read them (1.254.15: bringing people over uses no paid AI); what the
// AI answered about the one read in the archive is given back, and what it
// answers later (it was chosen for them, and still waits) goes to the CV that
// one became (GiveAnswers, when it is in).
func (s *Service) bringFiles(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []*record, how cvsHow, undo *[]func()) error {
	var own []ownFile
	var listed []ResumeFile
	for _, r := range records {
		r.docs = map[string]string{}
		for _, f := range r.files {
			if f.NoteID != nil {
				continue // a note's: stays with the note, on the archive page
			}
			file := ResumeFile{ID: f.ID}
			if f.Meta != nil {
				file.Meta = json.RawMessage(*f.Meta)
			}
			own, listed = append(own, ownFile{f, r}), append(listed, file)
			r.filesLeft++
		}
	}
	behind := "" // the last one added: the next is older
	added := slices.Clone(how.over)
	for _, i := range NewestFirst(listed) {
		f, r := own[i], own[i].of
		r.offered = append(r.offered, f.ID)
		if how.dry {
			r.filesLeft, r.filesAdded = r.filesLeft-1, r.filesAdded+1
			continue
		}
		data, err := s.readFile(f.StorageKey)
		if how.later && errors.Is(err, fs.ErrNotExist) {
			r.resumesLeft++
			continue
		}
		if err != nil {
			return err
		}
		cv := CVIn{FileName: f.FileName, Data: data, Dated: FileDate(listed[i].Meta), Behind: behind, Waited: how.waited, Over: how.over}
		if f.ID == r.answered.FileID {
			cv.Known = Answered{TextSHA256: r.answered.TextSha256, Answers: r.answered.AiAnswers}
		}
		doc, u, err := s.deps.Documents.AddCV(ctx, tx, p.TenantID, candidateID, cv)
		if u != nil {
			*undo = append(*undo, u)
		}
		if err != nil {
			return err
		}
		if doc == "" {
			r.resumesLeft++
			continue
		}
		r.filesLeft, r.docs[f.ID] = r.filesLeft-1, doc
		if !slices.Contains(added, doc) { // the same file twice is one CV, where it was added first
			behind, added = doc, append(added, doc)
			r.filesAdded++
		}
		if f.ID == r.answered.FileID {
			if err := database.AsSystem(ctx, tx, p.TenantID, func() error {
				return store.New(tx).SetJobadderCvDocument(ctx, store.SetJobadderCvDocumentParams{PersonID: r.ID, FileID: f.ID, DocumentID: &doc})
			}); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Service) readFile(key string) ([]byte, error) {
	f, err := s.files.Open(key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(io.LimitReader(f, maxFileBytes+1))
}
