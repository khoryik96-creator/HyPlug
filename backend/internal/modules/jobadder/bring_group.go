package jobadder

// Bring into HyPlug with JobAdder's own duplicates (1.205.0): someone kept
// twice in JobAdder (two ids: the same email or LinkedIn profile, or the
// same phone and a name that agrees) is one candidate. Bringing one in
// brings the others not brought in yet into the same candidate, in the same
// transaction: their notes (a note about both copied once) and files are
// added, and their archive rows open the candidate ("Brought into HyPlug").
// Their fields fill nothing: the one brought in is the record joined or
// made.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// keyedRow is an archive row with what tells who they are.
func keyedRow(r store.JobadderPerson) keyed {
	return keyed{id: r.ID, jobadderID: r.JobadderID, first: r.FirstName, last: r.LastName, email: r.Email, phone: r.Phone, mobile: r.Mobile,
		emailKey: r.EmailKey, linkedinKey: r.LinkedinKey, phoneKey: r.PhoneKey, mobileKey: r.MobileKey, title: r.CurrentTitle,
		employer: r.CurrentEmployer, candidateID: r.CandidateID, lastActive: r.LastActiveAt}
}

// bringAlike brings row's other JobAdder records in as the candidate out
// names (its notes already copied: copied counts them once).
func (s *Service) bringAlike(ctx context.Context, tx pgx.Tx, p authz.Principal, row store.JobadderPerson,
	copied []store.JobadderPersonNotesRow, waited bool, out *Outcome, undo *[]func()) error {
	q := store.New(tx)
	var others map[string][]Alike
	if err := database.AsSystem(ctx, tx, p.TenantID, func() error { // all of them, whatever the reader may see of the archive
		var err error
		others, err = s.alike(ctx, tx, []keyed{keyedRow(row)})
		return err
	}); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, n := range copied {
		seen[n.ID] = true
	}
	for _, other := range others[row.ID] {
		if other.CandidateID != nil {
			continue
		}
		o, err := q.LockJobadderPerson(ctx, other.ID)
		if database.IsNoRows(err) {
			continue
		}
		if err != nil {
			return err
		}
		if o.CandidateID != nil { // brought in meanwhile
			continue
		}
		var notes []store.JobadderPersonNotesRow
		var files []store.JobadderPersonFilesRow
		if err := database.AsSystem(ctx, tx, p.TenantID, func() error {
			if notes, err = q.JobadderPersonNotes(ctx, o.ID); err != nil {
				return err
			}
			files, err = q.JobadderPersonFiles(ctx, o.ID)
			return err
		}); err != nil {
			return err
		}
		fresh := notes[:0:0]
		for _, n := range notes {
			if !seen[n.ID] {
				seen[n.ID] = true
				fresh = append(fresh, n)
			}
		}
		notesAdded, err := s.bringNotes(ctx, tx, p, out.CandidateID, fresh, files)
		if err != nil {
			return err
		}
		filesAdded, filesLeft, err := s.bringFiles(ctx, tx, p, o.ID, out.CandidateID, files, map[string]string{}, waited, undo)
		if err != nil {
			return err
		}
		if err := q.SetJobadderPersonBrought(ctx, store.SetJobadderPersonBroughtParams{ID: o.ID, CandidateID: &out.CandidateID, BroughtBy: &p.UserID}); err != nil {
			return err
		}
		out.NotesAdded, out.FilesAdded, out.FilesLeft = out.NotesAdded+notesAdded, out.FilesAdded+filesAdded, out.FilesLeft+filesLeft
		out.AlsoBrought++
		if err := s.audit(ctx, tx, "jobadder.brought_in", "jobadder_person", o.ID, map[string]any{
			"candidateId": out.CandidateID, "joined": true, "by": other.By, "with": row.ID,
			"notesAdded": notesAdded, "filesAdded": filesAdded, "filesLeft": filesLeft,
		}); err != nil {
			return err
		}
	}
	return nil
}
