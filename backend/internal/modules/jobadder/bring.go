package jobadder

// Bring into HyPlug: an archive person becomes a live candidate through the
// one duplicate check (joined if they are here already: only empty fields
// filled), with their notes as notes and their résumés as CVs, in one
// transaction; the archive row then points at the candidate. Their pay
// stays on the archive (it is never copied), as do files HyPlug does not
// take as CVs and files of their notes. Nothing brought in fires an email,
// an automation, a reminder or an invoice: its dates are only written into
// the notes' text.

import (
	"context"
	"io"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Outcome is what bringing someone in did.
type Outcome struct {
	Brought
	NotesAdded, FilesAdded, FilesLeft int
	AlsoBrought                       int // their other JobAdder records, brought in with them
}

// Bring brings an archive person into HyPlug.
func (s *Service) Bring(ctx context.Context, p authz.Principal, id string) (Outcome, error) {
	return s.bring(ctx, p, id, bringing{})
}

// bringing is how someone is brought in when one press brings in many: done
// runs in the same transaction, after them (nil: nothing), and with quiet
// the company's webhooks are not told of them (Bring in all: everyone).
type bringing struct {
	done  func(tx pgx.Tx, out Outcome) error
	quiet bool
}

func (s *Service) bring(ctx context.Context, p authz.Principal, id string, how bringing) (Outcome, error) {
	var out Outcome
	var undo []func()
	saving := false           // all is written, the transaction is ending
	waited := how.done == nil // on their own, not one of a batch or a run: whoever pressed it waits for their CV
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if how.quiet {
			if err := audit.NoWebhooks(ctx, tx); err != nil {
				return err
			}
		}
		row, err := q.LockJobadderPerson(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("JobAdder record")
		}
		if err != nil {
			return err
		}
		if row.CandidateID != nil {
			return apperr.New(api.ErrorCodeJOBADDERALREADYBROUGHT, "This person was brought into HyPlug already.").
				WithDetail("candidateId", *row.CandidateID)
		}
		// What their résumé fixed, as accepted (the CV check, 1.206.0), in place of JobAdder's values.
		fixed, err := accepted(ctx, q, id)
		if err != nil {
			return err
		}
		out.Brought, err = s.deps.Candidates.BringIn(ctx, tx, p, fixed.Apply(incomingOf(ReadPerson([]byte(row.Record)), row.JobadderID)))
		if err != nil {
			return err
		}
		// All of their notes and files, whatever the reader may see of the archive.
		var notes []store.JobadderPersonNotesRow
		var files []store.JobadderPersonFilesRow
		if err := database.AsSystem(ctx, tx, p.TenantID, func() error {
			if notes, err = q.JobadderPersonNotes(ctx, id); err != nil {
				return err
			}
			files, err = q.JobadderPersonFiles(ctx, id)
			return err
		}); err != nil {
			return err
		}
		if out.NotesAdded, err = s.bringNotes(ctx, tx, p, out.CandidateID, notes, files); err != nil {
			return err
		}
		docs := map[string]string{} // the CVs the files became, by file
		if out.FilesAdded, out.FilesLeft, err = s.bringFiles(ctx, tx, p, id, out.CandidateID, files, docs, waited, &undo); err != nil {
			return err
		}
		if err := s.nameCorrected(ctx, tx, p, id, out.CandidateID, docs); err != nil {
			return err
		}
		if err := q.SetJobadderPersonBrought(ctx, store.SetJobadderPersonBroughtParams{ID: id, CandidateID: &out.CandidateID, BroughtBy: &p.UserID}); err != nil {
			return err
		}
		if err := s.audit(ctx, tx, "jobadder.brought_in", "jobadder_person", id, map[string]any{
			"candidateId": out.CandidateID, "joined": out.Joined, "by": out.By, "filled": out.Filled,
			"notesAdded": out.NotesAdded, "filesAdded": out.FilesAdded, "filesLeft": out.FilesLeft, "fromCV": fixed.Fields(),
		}); err != nil {
			return err
		}
		if err := s.bringAlike(ctx, tx, p, row, notes, waited, &out, &undo); err != nil {
			return err
		}
		if how.done != nil {
			if err := how.done(tx, out); err != nil {
				return err
			}
		}
		saving = true
		return nil
	})
	if err != nil {
		// A connection lost while the transaction ends may have saved it all
		// the same: their files are then left (at worst unused), never missing.
		for _, u := range undo {
			if !saving {
				u()
			}
		}
		return Outcome{}, err
	}
	return out, nil
}

// incomingOf is an archive person as the candidates module takes them (a
// name always: the record's, else its JobAdder id).
func incomingOf(person Person, jobadderID string) Incoming {
	in := Incoming{FirstName: person.FirstName, LastName: person.LastName, Email: person.Email,
		Phone: person.Mobile, AltPhone: person.Phone, LinkedinURL: person.LinkedinURL,
		CurrentTitle: person.Title, CurrentCompany: person.Employer, Location: person.Place}
	if in.Phone == nil {
		in.Phone, in.AltPhone = person.Phone, nil
	}
	if in.FirstName == "" && in.LastName == "" {
		in.FirstName = person.FullName(jobadderID)
	}
	return in
}

// bringNotes writes each archive note as the candidate's notes (one, or
// several when its text is longer than a note holds).
func (s *Service) bringNotes(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string,
	notes []store.JobadderPersonNotesRow, files []store.JobadderPersonFilesRow) (int, error) {
	attached := map[string]int{}
	for _, f := range files {
		if f.NoteID != nil {
			attached[*f.NoteID]++
		}
	}
	added := 0
	for i := len(notes) - 1; i >= 0; i-- { // oldest first, as they were written
		n := notes[i]
		for part, body := range LiveNotes(Note{Kind: n.Kind, Subject: n.Subject, Body: n.Body, Author: n.Author, At: n.NotedAt}, attached[n.ID]) {
			if _, err := s.deps.Notes.ImportNote(ctx, tx, p, "candidate", candidateID, body, "jobadder", PartWritten(n.NotedAt, part)); err != nil {
				return 0, err
			}
		}
		added++
	}
	return added, nil
}

// bringFiles keeps the person's résumés as the candidate's CVs; the rest
// (and any the profile has no room for) stay on the archive page. The free
// rules read them (1.254.15: bringing people over uses no paid AI); what the
// AI answered about the one read in the archive is given back, and what it
// answers later (it was chosen for them, and still waits) goes to the CV that
// one became (GiveAnswers, when it is in). waited: AddCV's.
func (s *Service) bringFiles(ctx context.Context, tx pgx.Tx, p authz.Principal, personID, candidateID string,
	files []store.JobadderPersonFilesRow, docs map[string]string, waited bool, undo *[]func()) (added, left int, err error) {
	var answered store.JobadderCvAnswersOfRow
	if err := database.AsSystem(ctx, tx, p.TenantID, func() error { // kept with a CV's text, which not everyone may read
		answered, err = store.New(tx).JobadderCvAnswersOf(ctx, personID)
		if database.IsNoRows(err) {
			return nil
		}
		return err
	}); err != nil {
		return 0, 0, err
	}
	for _, f := range files {
		if f.NoteID != nil {
			continue // a note's: stays with the note, on the archive page
		}
		var meta []byte
		if f.Meta != nil {
			meta = []byte(*f.Meta)
		}
		if !TakenAsCV(FileKind(meta)) {
			left++
			continue
		}
		data, err := s.readFile(f.StorageKey)
		if err != nil {
			return 0, 0, err
		}
		var known Answered
		if f.ID == answered.FileID {
			known = Answered{TextSHA256: answered.TextSha256, Answers: answered.AiAnswers}
		}
		doc, u, err := s.deps.Documents.AddCV(ctx, tx, p.TenantID, candidateID, f.FileName, data, known, waited)
		if u != nil {
			*undo = append(*undo, u)
		}
		if err != nil {
			return 0, 0, err
		}
		if doc != "" {
			added++
			docs[f.ID] = doc
			if f.ID == answered.FileID {
				if err := database.AsSystem(ctx, tx, p.TenantID, func() error {
					return store.New(tx).SetJobadderCvDocument(ctx, store.SetJobadderCvDocumentParams{PersonID: personID, FileID: f.ID, DocumentID: &doc})
				}); err != nil {
					return 0, 0, err
				}
			}
		} else {
			left++
		}
	}
	return added, left, nil
}

func (s *Service) readFile(key string) ([]byte, error) {
	f, err := s.files.Open(key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(io.LimitReader(f, maxFileBytes+1))
}
