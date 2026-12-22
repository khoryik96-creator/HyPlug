package jobadder

// Editing a waiting record (00341): what Make live writes of it, kept beside
// JobAdder's own record (edits), which is never changed. ApplyEdits
// (domain_edits.go) is the one place that puts them into a record.

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// WaitingEdit is a change to a waiting record: the fields set (nil: none),
// and those put back to what JobAdder sent. Version is the one it was read
// with.
type WaitingEdit struct {
	Version int
	Set     map[string]*string
	Reset   []string
}

// WaitingChoice is a company or contact a waiting record can be put on.
type WaitingChoice struct {
	ID, Name string
	Detail   *string
	InHyPlug bool // else waiting in the archive
}

// EditWaiting changes a waiting record's fields.
func (s *Service) EditWaiting(context.Context, authz.Principal, string, WaitingEdit) error {
	return errNotBuilt
}

// WaitingChoices are the companies, or a company's contacts, to choose from.
func (s *Service) WaitingChoices(_ context.Context, _ authz.Principal, _, _, _ string) ([]WaitingChoice, error) {
	return nil, errNotBuilt
}
