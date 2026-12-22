package jobadder

// Leaving waiting records out of Make live, and putting them back (00341):
// set_aside_at beside why it waits, which stays, so put back it is as it was. What hangs off one left out (a company's
// contacts, jobs and placements, a job's placements) is not left out with
// it: it goes on waiting, and a release leaves it waiting while its company
// or job is left out (CompanyLeftOut, JobLeftOut: waiting_stays.go).

import (
	"context"
	"errors"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Why a waiting record stays though nothing is wrong with it: its company,
// or a placement's job, was left out of Make live. Never kept as its
// left_out: it stays held, and goes live once that is put back.
const (
	CompanyLeftOut = "company_left_out"
	JobLeftOut     = "job_left_out"
)

// errNotBuilt is what the changes to the Waiting list answer until they are built.
var errNotBuilt = errors.New("changing the JobAdder Waiting list is not built yet")

// WaitingMatch is "all that match": the list's search and bucket, and how
// many it showed (another number now is refused: JOBADDER_WAITING_CHANGED).
type WaitingMatch struct {
	Bucket, Q string
	Matched   int
}

// WaitingChosen are the records of a kind a change is for: IDs, or Match,
// or (put back only) all that one leave-out took (Change).
type WaitingChosen struct {
	Entity string
	IDs    []string
	Match  *WaitingMatch
	Change string
}

// WithThem is what leaving records out keeps in the archive with them.
type WithThem struct {
	Count                                int // the records chosen
	Contacts, Jobs, Placements, Invoices int // that stay with their company or job
	JobsWithoutContact                   int // contacts: waiting jobs that go live without them
}

// CheckLeaveOut is what leaving the records chosen out would keep with them.
func (s *Service) CheckLeaveOut(context.Context, authz.Principal, WaitingChosen) (WithThem, error) {
	return WithThem{}, errNotBuilt
}

// LeaveOut leaves the records chosen out of Make live, all or none, and
// returns how many and the change's id (for Undo).
func (s *Service) LeaveOut(context.Context, authz.Principal, WaitingChosen) (int, string, error) {
	return 0, "", errNotBuilt
}

// PutBack puts records left out back on the Waiting list, all or none.
func (s *Service) PutBack(context.Context, authz.Principal, WaitingChosen) (int, error) {
	return 0, errNotBuilt
}
