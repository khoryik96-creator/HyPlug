package reports

// What is behind one performance number: the items themselves, as
// PerfItems lists them over a period's days or the whole range, named for
// the user.

import (
	"context"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// PerfItemsReport is what is behind one performance number.
type PerfItemsReport struct {
	From, To time.Time
	Users    []string // empty: the whole team
	Metric   string
	Total    int // how many there are; Items holds the newest MaxItems
	Items    []ItemView
}

// PerformanceItems lists what is behind one performance number over
// from..to (a period's row, or the whole range) for users (the whole team
// when none), counted by PerfItems as Performance counts it. Only the user's
// own unless they may see the team's.
func (s *Service) PerformanceItems(ctx context.Context, p authz.Principal, from, to *time.Time, users []string, metric string) (PerfItemsReport, error) {
	first, last, errs := s.perfRange(from, to)
	if err := errs.Err(); err != nil {
		return PerfItemsReport{}, err
	}
	if !p.Can(api.PermissionReportsTeamRead) {
		for _, u := range users {
			if u != p.UserID {
				return PerfItemsReport{}, apperr.New(api.ErrorCodeFORBIDDEN, "You may see only your own performance.")
			}
		}
	}
	who, _, counts := perfPeople(p, users)
	feesHidden := !p.Can(api.PermissionPlacementsFeesRead)
	out := PerfItemsReport{From: first, To: last, Users: who, Metric: metric}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		categories, err := s.deps.Activity.Categories(ctx, tx)
		if err != nil {
			return err
		}
		if !ValidPerfMetric(metric, categories) {
			return apperr.Validation(apperr.FieldErrors{{Field: "metric", Message: "is not a performance number or one of the company's stage categories"}})
		}
		f, err := s.perfFacts(ctx, tx, first, last, who, feesHidden)
		if err != nil {
			return err
		}
		var items []Item
		for _, it := range PerfItems(f, first, last, s.dayOf, counts) {
			if it.Activity == metric {
				items = append(items, it)
			}
		}
		if metric == ActPlacements {
			byStartDay(items)
		} else {
			s.newestFirst(items)
		}
		out.Total = len(items)
		if len(items) > MaxItems {
			items = items[:MaxItems]
		}
		out.Items, err = s.named(ctx, tx, p, items)
		return err
	})
	return out, tooMuch(err)
}

// byStartDay sorts placements by start day, the latest first; those starting
// the same day, the latest recorded first.
func byStartDay(items []Item) {
	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if !a.When.Equal(*b.When) {
			return a.When.After(*b.When)
		}
		return a.At.After(b.At)
	})
}
