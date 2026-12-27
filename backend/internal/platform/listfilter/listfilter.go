// Package listfilter is how a list (candidates, contacts, companies) is
// narrowed by what other modules know of its records (1.288.0): on a job
// now, a company with open jobs, nobody in touch for a while. internal/app
// gives each list the functions that find them (as folderfilter does for a
// folder's records), so the lists need not know those modules; each function
// refuses someone who may not read what it looks through (Needs).
package listfilter

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Holding finds the records of which something holds now.
type Holding func(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]string, error)

// InTouch finds the records someone was in touch with since then.
type InTouch func(ctx context.Context, tx pgx.Tx, p authz.Principal, since time.Time) ([]string, error)

// IDs is nil when the list is not narrowed by it (or it is not wired in),
// else the records of which it holds.
func (f Holding) IDs(ctx context.Context, tx pgx.Tx, p authz.Principal, on bool) ([]string, error) {
	if !on || f == nil {
		return nil, nil
	}
	ids, err := f(ctx, tx, p)
	if ids == nil {
		ids = []string{} // none, not all
	}
	return ids, err
}

// Within days: those someone was in touch with in the last days (whom
// "quiet for" leaves out); nil without days.
func (f InTouch) Within(ctx context.Context, tx pgx.Tx, p authz.Principal, days *int) ([]string, error) {
	if days == nil || f == nil {
		return nil, nil
	}
	return f(ctx, tx, p, time.Now().Add(-time.Duration(*days)*24*time.Hour))
}

// Both is the records in each of two lists, in a's order; a list that is
// nil leaves nobody out.
func Both(a, b []string) []string {
	if a == nil {
		return b
	}
	if b == nil {
		return a
	}
	in := make(map[string]bool, len(b))
	for _, id := range b {
		in[id] = true
	}
	out := []string{}
	for _, id := range a {
		if in[id] {
			out = append(out, id)
		}
	}
	return out
}

// Needs refuses a filter to someone without one of these permissions.
func Needs(p authz.Principal, field, message string, permissions ...api.Permission) error {
	for _, perm := range permissions {
		if !p.Can(perm) {
			return apperr.Validation(apperr.FieldErrors{{Field: field, Message: message}})
		}
	}
	return nil
}

// Counted is a filter's number; nil when it can not be used (not theirs to
// use, or its folder is gone), which is no reason to refuse the others.
func Counted(n int32, err error) (*int, error) {
	var refused *apperr.Error
	if errors.As(err, &refused) {
		return nil, nil //nolint:nilnil // no number is a valid answer: not counted
	}
	if err != nil {
		return nil, err
	}
	out := int(n)
	return &out, nil
}
