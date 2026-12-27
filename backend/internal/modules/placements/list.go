package placements

// The placements list (the dashboard, and an application's placement).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// Filter narrows the list of placements.
type Filter struct {
	ApplicationID, Status, InvoiceStatus *string
	StartFrom, StartTo                   *time.Time
	// IncludeSalary: the agreed salaries are shown (and counted as shown);
	// without it they are left out of the money.
	IncludeSalary bool
}

// Listed is a page of the list: the placements (at most 500), how many match
// in all, and with placements.fees:read their fee totals.
type Listed struct {
	Items  []View
	Total  int
	Totals []FeeTotal
}

// takes says whether a placement is one the filter asks for, its application aside.
func (f Filter) takes(r store.Placement) bool {
	invoiced := r.InvoiceStatus
	if r.ImportedFrom != nil {
		invoiced = Invoiced // there
	}
	return (f.Status == nil || r.Status == *f.Status) && (f.InvoiceStatus == nil || invoiced == *f.InvoiceStatus) &&
		inPeriod(r.StartDate, f.StartFrom, f.StartTo)
}

// List returns placements, newest start first (at most 500), and (with
// placements.fees:read) the fee totals of every matching one that stands.
// An application's is JobAdder's of them on that job, when none was recorded here.
func (s *Service) List(ctx context.Context, p authz.Principal, f Filter) (Listed, error) {
	var out []View
	var totals []FeeTotal
	var total int64
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		rows, err := q.ListPlacements(ctx, store.ListPlacementsParams{
			ApplicationID: f.ApplicationID, Status: f.Status, InvoiceStatus: f.InvoiceStatus, StartFrom: f.StartFrom, StartTo: f.StartTo,
		})
		if err != nil {
			return err
		}
		if total, err = q.CountPlacements(ctx, store.CountPlacementsParams{
			ApplicationID: f.ApplicationID, Status: f.Status, InvoiceStatus: f.InvoiceStatus, StartFrom: f.StartFrom, StartTo: f.StartTo,
		}); err != nil {
			return err
		}
		if f.ApplicationID != nil && total == 0 { // none recorded here: the one JobAdder had of them on that job
			imported, err := s.importedOn(ctx, tx, []string{*f.ApplicationID})
			if err != nil {
				return err
			}
			if r, ok := imported[*f.ApplicationID]; ok && f.takes(r) {
				rows, total = append(rows, r), 1
			}
		}
		if out, err = s.views(ctx, tx, p, rows); err != nil {
			return err
		}
		if !f.IncludeSalary {
			withoutSalaries(out)
		} else if err := salaryview.In(ctx, tx, s.salaryViews, salaryview.Placement, salaryOf(out)...); err != nil {
			return err
		}
		if !p.Can(api.PermissionPlacementsFeesRead) {
			return nil
		}
		var there []FeeLine
		if f.ApplicationID != nil && len(out) == 1 && out[0].Imported != nil && out[0].Money != nil && out[0].Money.FeeAmount != nil {
			there = []FeeLine{{Status: out[0].Details.Status, InvoiceStatus: "jobadder", Amount: *out[0].Money.FeeAmount, Currency: *out[0].Money.FeeCurrency}}
		}
		sums, err := q.PlacementFeeTotals(ctx, store.PlacementFeeTotalsParams{
			ApplicationID: f.ApplicationID, Status: f.Status, InvoiceStatus: f.InvoiceStatus, StartFrom: f.StartFrom, StartTo: f.StartTo,
		})
		if err != nil {
			return err
		}
		moved, err := s.retainerLines(ctx, tx, func(r store.Placement) bool {
			return (f.ApplicationID == nil || appID(r) == *f.ApplicationID) && f.takes(r)
		})
		totals = feeTotals(len(sums), func(i int) (string, string, string) { return sums[i].Currency, sums[i].InvoiceStatus, sums[i].Total }, append(moved, there...)...)
		return err
	})
	return Listed{Items: out, Total: int(total), Totals: totals}, err
}
