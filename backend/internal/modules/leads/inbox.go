package leads

// The morning lead inbox (1.179.0), Leads › Today: the fresh open leads not
// looked at yet, best first (inbox_rules.go), and how the morning search of
// JobStreet stands today (morning.go).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// InboxView is the inbox as one user sees it.
type InboxView struct {
	Day     time.Time // today, midnight UTC
	Items   []InboxItem
	More    int
	Morning MorningView
}

// today is the date in the server's time zone, as midnight UTC (how dates are kept).
func (s *Service) today(t time.Time) time.Time {
	zone := s.search.Zone
	if zone == nil {
		zone = time.UTC
	}
	local := t.In(zone)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}

// Inbox returns today's leads, best first, and the morning search's state.
func (s *Service) Inbox(ctx context.Context, p authz.Principal) (InboxView, error) {
	at := time.Now()
	out := InboxView{Day: s.today(at)}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).InboxLeads(ctx, store.InboxLeadsParams{Since: at.Add(-InboxDays * 24 * time.Hour), RowLimit: inboxLooksAt})
		if err != nil {
			return err
		}
		views := make([]LeadView, len(rows))
		ptrs := make([]*LeadView, len(rows))
		people := make(map[string]int, len(rows))
		for i, r := range rows {
			views[i] = LeadView{Lead: r.JobLead, Favorite: r.Favorite}
			ptrs[i] = &views[i]
			people[r.JobLead.ID] = int(r.People)
		}
		if err := s.withSignals(ctx, tx, ptrs); err != nil {
			return err
		}
		out.Items, out.More = RankInbox(views, people, InboxSize)
		shown := make([]*LeadView, len(out.Items))
		ids := make([]string, len(out.Items))
		for i := range out.Items {
			shown[i] = &out.Items[i].View
			ids[i] = out.Items[i].View.Lead.ID
		}
		found, err := s.foundFor(ctx, tx, ids)
		if err != nil {
			return err
		}
		for _, v := range shown {
			v.FoundFor = found[v.Lead.ID]
		}
		if err := s.withPages(ctx, tx, shown); err != nil {
			return err
		}
		out.Morning, err = s.morningIn(ctx, tx, p, out.Day)
		return err
	})
	return out, err
}
