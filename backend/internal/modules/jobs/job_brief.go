package jobs

// Job brief (1.308.0): the calls with the client in which they said what a
// job asks for. A business development call, an update call or a client
// meeting with one of the client's contacts is tagged Job brief (the notes
// module), and a job uses those chosen for it beside its description: its
// possible candidates are looked for with them, and the AI reads them when
// it scores a CV for the job. Nothing here copies a call's words: a job
// only names the calls it uses.

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// maxJobBriefs is how many calls a job can use as its brief.
const maxJobBriefs = 10

// BriefCall is a call tagged Job brief, as a job shows it.
type BriefCall struct {
	NoteID, Kind, Body     string
	Sensitive              bool // only for those who may read sensitive notes
	AuthorName             string
	CreatedAt              time.Time
	EditedAt               *time.Time
	Mentions, Attendees    []BriefPerson
	ContactID, ContactName string // whom the call was with
	ContactTitle           *string
	CompanyID              string // where they work now
	Used                   bool   // the job uses it
}

// BriefPerson is a teammate tagged in a call, or who joined it.
type BriefPerson struct{ ID, Name string }

// BriefCalls is where the calls tagged Job brief are kept (the notes
// module, adapted in internal/app).
type BriefCalls interface {
	// Tagged are those with the company's contacts, and those of noteIDs
	// that still are tagged, newest first: what whoever is at work may read,
	// with contacts who are not in the Bin.
	Tagged(ctx context.Context, tx pgx.Tx, companyID string, noteIDs []string) ([]BriefCall, error)
}

// UseBriefCalls gives the module the calls a job can use as its brief, once
// the module that keeps them exists.
func (m *Module) UseBriefCalls(calls BriefCalls) { m.service.calls = calls }

// JobBriefNotes returns the notes of the calls a job uses as its brief, in
// the order they were chosen, in the caller's transaction (matching reads
// them beside the job's description).
func (m *Module) JobBriefNotes(ctx context.Context, tx pgx.Tx, jobID string) ([]string, error) {
	return store.New(tx).JobBriefNotes(ctx, jobID)
}

// ForgetJobBrief takes a call off every job that uses it, in the transaction
// that takes its tag off or deletes it.
func (m *Module) ForgetJobBrief(ctx context.Context, tx pgx.Tx, noteID string) error {
	jobIDs, err := store.New(tx).ForgetJobBrief(ctx, noteID)
	if err != nil {
		return err
	}
	for _, id := range jobIDs {
		if err := briefChanged(ctx, tx, "job.brief_removed", id, noteID); err != nil {
			return err
		}
	}
	return nil
}

// briefChanged says in a job's Activity that a call was chosen as its brief
// or taken off: which one, never what was said.
func briefChanged(ctx context.Context, tx pgx.Tx, action, jobID, noteID string) error {
	return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "job", EntityID: jobID, Changes: map[string]any{"noteId": noteID}})
}

// mayReadCalls refuses someone whose role reads no notes, or no contacts: a
// brief is calls with the client's people.
func mayReadCalls(p authz.Principal) error {
	for _, need := range []api.Permission{api.PermissionNotesRead, api.PermissionContactsRead} {
		if !p.Can(need) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "A job's brief is calls with the client's contacts, and your role may not read them.").
				WithDetail("permission", need)
		}
	}
	return nil
}

// JobBriefs lists the client's calls tagged Job brief, newest first, and
// which of them the job uses.
func (s *Service) JobBriefs(ctx context.Context, p authz.Principal, jobID string) ([]BriefCall, error) {
	if err := mayReadCalls(p); err != nil {
		return nil, err
	}
	var out []BriefCall
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := getRow(ctx, q, jobID)
		if err != nil {
			return err
		}
		used, err := q.JobBriefNotes(ctx, jobID)
		if err != nil {
			return err
		}
		if out, err = s.calls.Tagged(ctx, tx, row.CompanyID, used); err != nil {
			return err
		}
		for i := range out {
			out[i].Used = slices.Contains(used, out[i].NoteID)
		}
		return nil
	})
	return out, err
}

// UseJobBrief has a job use a call as its brief from now on. Used already,
// nothing changes.
func (s *Service) UseJobBrief(ctx context.Context, p authz.Principal, jobID, noteID string) error {
	if err := mayReadCalls(p); err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.LockJobOrder(ctx, jobID)
		if database.IsNoRows(err) {
			return apperr.NotFound("job")
		}
		if err != nil {
			return err
		}
		used, err := q.JobBriefNotes(ctx, jobID)
		if err != nil || slices.Contains(used, noteID) {
			return err
		}
		calls, err := s.calls.Tagged(ctx, tx, "", append(used, noteID))
		if err != nil {
			return err
		}
		if problem := briefProblem(calls, noteID, row.CompanyID); problem != "" {
			return apperr.New(api.ErrorCodeJOBBRIEFNOTUSABLE, problem)
		}
		if _, err := q.AddJobBrief(ctx, store.AddJobBriefParams{JobID: jobID, NoteID: noteID}); err != nil {
			return err
		}
		// Someone worked on the company's job: it is touched (stale records).
		if err := s.companies.Touch(ctx, tx, row.CompanyID); err != nil {
			return err
		}
		return briefChanged(ctx, tx, "job.brief_chosen", jobID, noteID)
	})
}

// briefProblem says why a job of this company cannot use a call as its brief
// ("" when it can). tagged are the call, while it is tagged, and those the
// job uses already, as its page shows them.
func briefProblem(tagged []BriefCall, noteID, companyID string) string {
	at := slices.IndexFunc(tagged, func(c BriefCall) bool { return c.NoteID == noteID })
	switch {
	case at < 0:
		return "This call is not tagged Job brief any more, or it is gone. Open the tab again to see the calls there are."
	case tagged[at].CompanyID != companyID:
		return "This call was with a contact of another company than the job's."
	case len(tagged) > maxJobBriefs:
		return fmt.Sprintf("A job uses at most %d calls as its brief: take one off first.", maxJobBriefs)
	}
	return ""
}

// DropJobBrief has a job no longer use a call. Not used, nothing changes.
func (s *Service) DropJobBrief(ctx context.Context, p authz.Principal, jobID, noteID string) error {
	if err := mayReadCalls(p); err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := getRow(ctx, q, jobID)
		if err != nil {
			return err
		}
		n, err := q.RemoveJobBrief(ctx, store.RemoveJobBriefParams{JobID: jobID, NoteID: noteID})
		if err != nil || n == 0 {
			return err
		}
		if err := s.companies.Touch(ctx, tx, row.CompanyID); err != nil {
			return err
		}
		return briefChanged(ctx, tx, "job.brief_removed", jobID, noteID)
	})
}
