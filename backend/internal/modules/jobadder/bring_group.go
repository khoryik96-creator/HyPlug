package jobadder

// Bring into HyPlug with JobAdder's own duplicates (1.205.0): someone kept
// twice in JobAdder (two ids: the same email or LinkedIn profile and no
// clearly different name, or the same phone and a name that agrees) is one
// candidate. Bringing one in brings the others not brought in yet into the
// same candidate, in the same transaction: what the one brought in lacks is
// filled from them before anyone asks who it is (1.262.0: so that whoever
// comes later with the other's phone is found to be them too), their notes
// (a note about both copied once) and résumés are added, and their archive
// rows open the candidate ("Brought into HyPlug").

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// record is one of a person's JobAdder records, being brought in.
type record struct {
	store.JobadderPerson
	by       string   // what shows they are the one asked for ("": it is that one)
	fixed    Accepted // what their résumé fixed, as accepted (the CV check, 1.206.0)
	incoming Incoming // with it in place of JobAdder's values
	notes    []store.JobadderPersonNotesRow
	files    []store.JobadderPersonFilesRow
	answered store.JobadderCvAnswersOfRow // by the paid AI, about the résumé read in the archive

	notesAdded, filesAdded, filesLeft, resumesLeft int
	filesGone                                      int                 // its résumés gone from the file store, passed over
	wrote                                          map[string][]string // the candidate's notes its notes are, by note
	kept                                           map[string]CVKept   // the CVs its files became, by file
	offered                                        []string            // its files offered to the profile, those left out too
}

// keyedRow is an archive row with what tells who they are.
func keyedRow(r store.JobadderPerson) keyed {
	return keyed{id: r.ID, jobadderID: r.JobadderID, first: r.FirstName, last: r.LastName, email: r.Email, phone: r.Phone, mobile: r.Mobile,
		emailKey: r.EmailKey, linkedinKey: r.LinkedinKey, phoneKey: r.PhoneKey, mobileKey: r.MobileKey, title: r.CurrentTitle,
		employer: r.CurrentEmployer, candidateID: r.CandidateID, lastActive: r.LastActiveAt}
}

// recordsOf are the person's records not brought in yet, id's first, each
// locked, with all of its notes and files and what the AI answered about its
// résumé (whatever the reader may see of the archive, or of CVs' text).
func (s *Service) recordsOf(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) ([]*record, error) {
	q := store.New(tx)
	row, err := q.LockJobadderPerson(ctx, id)
	if database.IsNoRows(err) {
		return nil, apperr.NotFound("JobAdder record")
	}
	if err != nil {
		return nil, err
	}
	if row.CandidateID != nil {
		return nil, apperr.New(api.ErrorCodeJOBADDERALREADYBROUGHT, "This person was brought into HyPlug already.").
			WithDetail("candidateId", *row.CandidateID)
	}
	records := []*record{{JobadderPerson: row}}
	err = database.AsSystem(ctx, tx, p.TenantID, func() error {
		others, err := s.alike(ctx, tx, []keyed{keyedRow(row)})
		if err != nil {
			return err
		}
		for _, other := range others[row.ID] {
			if other.CandidateID != nil {
				continue
			}
			o, err := q.LockJobadderPerson(ctx, other.ID)
			if database.IsNoRows(err) || (err == nil && o.CandidateID != nil) { // gone, or brought in meanwhile
				continue
			}
			if err != nil {
				return err
			}
			records = append(records, &record{JobadderPerson: o, by: other.By})
		}
		for _, r := range records {
			if r.fixed, err = accepted(ctx, q, r.ID); err != nil {
				return err
			}
			r.incoming = r.fixed.Apply(incomingOf(ReadPerson([]byte(r.Record)), r.JobadderID))
			if r.incoming.Extras, err = extrasOf(ctx, q, r.JobadderPerson); err != nil {
				return err
			}
			r.incoming.KnownName = knownName(r.incoming.FirstName + " " + r.incoming.LastName)
			if r.notes, err = q.JobadderPersonNotes(ctx, r.ID); err != nil {
				return err
			}
			if r.files, err = q.JobadderPersonFiles(ctx, r.ID); err != nil {
				return err
			}
			if r.answered, err = q.JobadderCvAnswersOf(ctx, r.ID); err != nil && !database.IsNoRows(err) {
				return err
			}
		}
		return nil
	})
	if first := &records[0].incoming; err == nil && first.KnownName == "" { // named by another of theirs
		for _, r := range records[1:] {
			if r.incoming.KnownName != "" {
				first.FirstName, first.LastName, first.KnownName = r.incoming.FirstName, r.incoming.LastName, r.incoming.KnownName
				break
			}
		}
	}
	return records, err
}

// extrasOf is what else HyPlug has a place for in a person's record, their pay
// with it: as the system (someone who may not see it brings it in all the same).
func extrasOf(ctx context.Context, q *store.Queries, p store.JobadderPerson) (Extras, error) {
	whole, err := q.JobadderPersonWhole(ctx, p.ID)
	if err != nil && !database.IsNoRows(err) {
		return Extras{}, err
	}
	return ReadExtras([]byte(p.Record), []byte(whole)), nil
}

// incomingRest are the others' values, for what the first lacks.
func incomingRest(records []*record) []Incoming {
	var out []Incoming
	for _, r := range records[1:] {
		out = append(out, r.incoming)
	}
	return out
}

// setBrought has each record open the candidate out names from now on, and
// counts what came with them.
func (s *Service) setBrought(ctx context.Context, tx pgx.Tx, p authz.Principal, records []*record, out *Outcome) error {
	q := store.New(tx)
	if err := given(ctx, tx, p.TenantID, records); err != nil {
		return err
	}
	for i, r := range records {
		if err := s.nameCorrected(ctx, tx, p, r.ID, out.CandidateID, r.kept); err != nil {
			return err
		}
		if err := q.SetJobadderPersonBrought(ctx, store.SetJobadderPersonBroughtParams{ID: r.ID, CandidateID: &out.CandidateID, BroughtBy: &p.UserID}); err != nil {
			return err
		}
		changes := map[string]any{"candidateId": out.CandidateID, "joined": out.Joined, "by": out.By, "filled": out.Filled}
		if i > 0 {
			changes = map[string]any{"candidateId": out.CandidateID, "joined": true, "by": r.by, "with": records[0].ID}
			out.AlsoBrought++
		}
		changes["notesAdded"], changes["filesAdded"], changes["filesLeft"], changes["fromCV"] = r.notesAdded, r.filesAdded, r.filesLeft, r.fixed.Fields()
		if err := s.audit(ctx, tx, "jobadder.brought_in", "jobadder_person", r.ID, changes); err != nil {
			return err
		}
		out.NotesAdded, out.FilesAdded = out.NotesAdded+r.notesAdded, out.FilesAdded+r.filesAdded
		out.FilesLeft, out.ResumesLeft = out.FilesLeft+r.filesLeft, out.ResumesLeft+r.resumesLeft
	}
	return nil
}
