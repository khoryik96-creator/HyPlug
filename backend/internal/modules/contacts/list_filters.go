package contacts

// The filters of the contact list, as its query takes them, and how many
// contacts some of them find (the numbers on the list's views, 1.288.0).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ownerfilter"
)

// narrowed is a list's filters: everything but its words and its order.
func (s *Service) narrowed(ctx context.Context, tx pgx.Tx, p authz.Principal, f Filter) (store.CountContactsParams, error) {
	by := store.CountContactsParams{Status: f.Status, Role: f.Role, RoleNotSet: f.Role == nil && f.RoleNotSet, Owners: f.Owners.Owners(), NoOwner: f.Owners.None}
	if f.Stale {
		since := StaleSince(time.Now())
		by.UntouchedSince = &since
	}
	var err error
	if by.InIds, err = s.folderItems.IDs(ctx, tx, p, f.Folder); err != nil {
		return by, err
	}
	if by.CompanyIds, err = s.hiring.IDs(ctx, tx, p, f.WithOpenJobs); err != nil {
		return by, err
	}
	by.NotIds, err = s.touched.Within(ctx, tx, p, f.QuietDays)
	return by, err
}

// Counts returns how many contacts each filter finds, in their order; nil for
// one the user may not use, or whose folder is gone.
func (s *Service) Counts(ctx context.Context, p authz.Principal, filters []Filter) ([]*int, error) {
	out := make([]*int, len(filters))
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		for i, f := range filters {
			n, err := s.found(ctx, tx, p, f)
			if out[i], err = listfilter.Counted(n, err); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

func (s *Service) found(ctx context.Context, tx pgx.Tx, p authz.Principal, f Filter) (int32, error) {
	by, err := s.narrowed(ctx, tx, p, f)
	if err != nil {
		return 0, err
	}
	return store.New(tx).CountContacts(ctx, by)
}

// CountContacts handles POST /v1/contacts/counts.
func (h *HTTP) CountContacts(ctx context.Context, req api.CountContactsRequestObject) (api.CountContactsResponseObject, error) {
	p := authz.MustFromContext(ctx)
	filters := make([]Filter, len(req.Body.Filters))
	for i, b := range req.Body.Filters {
		filters[i] = Filter{
			Status: c.Convert[string](b.Status), Role: b.Role, RoleNotSet: isTrue(b.RoleNotSet), Folder: b.Folder,
			Stale: isTrue(b.Stale), WithOpenJobs: isTrue(b.WithOpenJobs), QuietDays: b.QuietDays,
			Owners: ownerfilter.Of(b.Owners, p.UserID),
		}
	}
	counts, err := h.svc.Counts(ctx, p, filters)
	if err != nil {
		return nil, err
	}
	return api.CountContacts200JSONResponse{Counts: c.EachOrNull(counts)}, nil
}

func isTrue(b *bool) bool { return b != nil && *b }
