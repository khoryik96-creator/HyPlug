package jobadder

// Bring into HyPlug: an archive person becomes a live candidate through the
// one duplicate check (joined if they are here already: only empty fields
// filled), with their notes as notes and their résumés as CVs, in one
// transaction; the archive row then points at the candidate, and so do their
// other JobAdder records (bring_group.go). What else HyPlug has a place for
// comes along too: their work status, IT skills and salary (domain_extras.go),
// and their applications to jobs that are live (import_applications.go).
// Pay it cannot hold as written (one per week, say) stays on the
// archive, as do files HyPlug does not take as CVs and files of their notes.
// Nothing brought in fires an email, an automation, a reminder
// or an invoice: its dates are only written into the notes' text.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Outcome is what bringing someone in did.
type Outcome struct {
	Brought
	NotesAdded, FilesAdded, FilesLeft int
	ResumesLeft                       int // of FilesLeft, their résumés
	AlsoBrought                       int // their other JobAdder records, brought in with them
	Applications                      int // the live jobs JobAdder had them on: they are on them now
}

// Bring brings an archive person into HyPlug.
func (s *Service) Bring(ctx context.Context, p authz.Principal, id string) (Outcome, error) {
	return s.bringAgain(ctx, p, id, bringing{})
}

// bringAgain is bring, tried again when another change at the same moment
// was in its way (two people brought onto the same new jobs, say).
func (s *Service) bringAgain(ctx context.Context, p authz.Principal, id string, how bringing) (out Outcome, err error) {
	err = tryAgain(ctx, func() error {
		out, err = s.bring(ctx, p, id, how)
		return err
	})
	return out, err
}

// tryAgain runs do, at most three times while others were at work on the same.
func tryAgain(ctx context.Context, do func() error) error {
	err := do()
	for try := 1; try < 3 && err != nil && troubleOf(err) == troubleAgain && ctx.Err() == nil; try++ {
		time.Sleep(time.Duration(try) * 100 * time.Millisecond)
		err = do()
	}
	return err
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
		if err := notWhileImporting(ctx, q); err != nil {
			return err
		}
		records, err := s.recordsOf(ctx, tx, p, id)
		if err != nil {
			return err
		}
		if out.Brought, err = s.deps.Candidates.BringIn(ctx, tx, p, records[0].incoming, incomingRest(records)...); err != nil {
			return err
		}
		if err := s.bringNotes(ctx, tx, p, out.CandidateID, records); err != nil {
			return err
		}
		has, err := s.hadBefore(ctx, tx, p.TenantID, out.Brought)
		if err != nil {
			return err
		}
		if err := s.bringFiles(ctx, tx, p, out.CandidateID, records, cvsHow{waited: waited, has: has}, &undo); err != nil {
			return err
		}
		if err := s.setBrought(ctx, tx, p, records, &out); err != nil {
			return err
		}
		if err := database.AsSystem(ctx, tx, p.TenantID, func() (err error) { // on their jobs, whatever p may see of those
			out.Applications, err = s.putApplications(ctx, tx, out.CandidateID)
			return err
		}); err != nil {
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
