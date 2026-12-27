package companies

// The filters of the company list, as its query takes them, and how many
// companies some of them find (the numbers on the list's views, 1.288.0).

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ownerfilter"
)

// narrowed is a list's filters: everything but its words and its order.
func (s *Service) narrowed(ctx context.Context, tx pgx.Tx, p authz.Principal, f ListFilter) (store.CountCompaniesParams, error) {
	by := store.CountCompaniesParams{Type: f.Type, Category: f.Category, Owners: f.Owners.Owners(), NoOwner: f.Owners.None}
	if f.Stale {
		since := StaleSince(time.Now())
		by.UntouchedSince = &since
	}
	var err error
	if by.InIds, err = s.folderItems.IDs(ctx, tx, p, f.Folder); err != nil {
		return by, err
	}
	if f.HiringElsewhere {
		elsewhere, err := s.hiringElsewhere(ctx, tx, p)
		if err != nil {
			return by, err
		}
		by.InIds = listfilter.Both(elsewhere, by.InIds)
	}
	by.NotIds, err = s.touched.Within(ctx, tx, p, f.QuietDays)
	return by, err
}

// hiringElsewhere returns the companies with job ads out now and no job with
// the agency that is open or on hold.
func (s *Service) hiringElsewhere(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]string, error) {
	if err := listfilter.Needs(p, "hiringElsewhere", "needs a role that may see leads and jobs", api.PermissionLeadsRead, api.PermissionJobsRead); err != nil {
		return nil, err
	}
	rows, err := store.New(tx).EveryCompanyName(ctx)
	if err != nil {
		return nil, err
	}
	names := make(map[string]string, len(rows))
	for _, r := range rows {
		names[r.ID] = r.Name
	}
	ads, err := s.dealings.AdsOut(ctx, tx, names)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(ads))
	for id := range ads {
		out = append(out, id)
	}
	open, err := s.dealings.OpenJobs(ctx, tx, out)
	return slices.DeleteFunc(out, func(id string) bool { return len(open[id]) > 0 }), err
}

// Counts returns how many companies each filter finds, in their order; nil for
// one the user may not use, or whose folder is gone.
func (s *Service) Counts(ctx context.Context, p authz.Principal, filters []ListFilter) ([]*int, error) {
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

func (s *Service) found(ctx context.Context, tx pgx.Tx, p authz.Principal, f ListFilter) (int32, error) {
	by, err := s.narrowed(ctx, tx, p, f)
	if err != nil {
		return 0, err
	}
	return store.New(tx).CountCompanies(ctx, by)
}

// CountCompanies handles POST /v1/companies/counts.
func (h *HTTP) CountCompanies(ctx context.Context, req api.CountCompaniesRequestObject) (api.CountCompaniesResponseObject, error) {
	p := authz.MustFromContext(ctx)
	filters := make([]ListFilter, len(req.Body.Filters))
	for i, b := range req.Body.Filters {
		filters[i] = ListFilter{
			Type: c.Convert[string](b.Type), Category: b.Category, Folder: b.Folder,
			Stale: isTrue(b.Stale), HiringElsewhere: isTrue(b.HiringElsewhere), QuietDays: b.QuietDays,
			Owners: ownerfilter.Of(b.Owners, p.UserID),
		}
	}
	counts, err := h.svc.Counts(ctx, p, filters)
	if err != nil {
		return nil, err
	}
	return api.CountCompanies200JSONResponse{Counts: c.EachOrNull(counts)}, nil
}

func isTrue(b *bool) bool { return b != nil && *b }
