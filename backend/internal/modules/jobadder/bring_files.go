package jobadder

// Bring into HyPlug (bring.go): the archive's notes and résumés of someone,
// from each of their records.

import (
	"context"
	"encoding/json"
	"io"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// bringNotes writes each archive note as the candidate's notes (one, or
// several when its text is longer than a note holds); one about two of their
// records once.
func (s *Service) bringNotes(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []*record) error {
	written := map[string]bool{}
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
// one became (GiveAnswers, when it is in). waited: CVIn's.
func (s *Service) bringFiles(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []*record, waited bool, undo *[]func()) error {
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
	var added []string
	for _, i := range NewestFirst(listed) {
		f, r := own[i], own[i].of
		data, err := s.readFile(f.StorageKey)
		if err != nil {
			return err
		}
		cv := CVIn{FileName: f.FileName, Data: data, Dated: FileDate(listed[i].Meta), Behind: behind, Waited: waited}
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
