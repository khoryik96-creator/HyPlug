package today

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Service holds the today use cases.
type Service struct {
	pool *pgxpool.Pool
	src  Sources
	zone *time.Location
	now  func() time.Time
}

// List is the user's Today list: at most Shown rows, best first.
type List struct {
	Items                         []Item
	Total                         int // rows in the filter asked for
	Counts                        Counts
	DoneToday, TotalToday, PutOff int
	AsOf                          time.Time
}

// List is the user's Today list, best first and cut to Shown rows. category
// and kinds (when not empty) keep only those rows before the cut; the counts
// are always those of the whole list.
func (s *Service) List(ctx context.Context, p authz.Principal, category string, kinds []string) (List, error) {
	now := s.now()
	out := List{AsOf: now}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		items, err := s.items(ctx, tx, p, now)
		if err != nil {
			return err
		}
		q := store.New(tx)
		out.Counts = Count(items)
		if category != "" {
			items = slices.DeleteFunc(items, func(it Item) bool { return it.Category != category })
		}
		if len(kinds) > 0 {
			items = slices.DeleteFunc(items, func(it Item) bool { return !slices.Contains(kinds, it.Kind) })
		}
		out.Total = len(items)
		out.Items = items[:min(len(items), Shown)]
		dayStart, tomorrow := DayStart(now, s.zone)
		counts, err := q.MarkCounts(ctx, store.MarkCountsParams{DayStart: dayStart, Tomorrow: tomorrow})
		if err != nil {
			return err
		}
		out.DoneToday, out.PutOff = int(counts.DoneToday), int(counts.PutOff)
		out.TotalToday = out.DoneToday + out.Counts.All
		return nil
	})
	return out, err
}

// items is the user's list as shown: built, without the rows they marked
// done, later or stop, best first.
func (s *Service) items(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time) ([]Item, error) {
	in, err := s.gather(ctx, tx, p, now)
	if err != nil {
		return nil, err
	}
	items := Build(in, now, s.zone)
	keys := make([]string, len(items))
	for i, it := range items {
		keys[i] = it.Key
	}
	rows, err := store.New(tx).MarksFor(ctx, keys)
	if err != nil {
		return nil, err
	}
	marks := make(map[string]Mark, len(rows))
	for _, r := range rows {
		marks[r.ItemKey] = Mark{Mark: r.Mark, Until: r.Until}
	}
	items = slices.DeleteFunc(items, func(it Item) bool { m, ok := marks[it.Key]; return !Shows(it.Kind, m, ok, now) })
	Rank(items, Day(now, s.zone), s.zone)
	return items, nil
}

// Mark marks one of the user's rows: done (gone for good; a task is ticked
// off), later (gone until when: later_today, tomorrow or next_week) or stop
// (no more chasers of that kind for that item).
func (s *Service) Mark(ctx context.Context, p authz.Principal, key, mark, when string) (Mark, error) {
	kind, err := CheckMark(key, mark)
	if err != nil {
		return Mark{}, err
	}
	var until *time.Time
	if mark == Later {
		t, err := LaterUntil(when, s.now(), s.zone)
		if err != nil {
			return Mark{}, err
		}
		until = &t
	}
	var out Mark
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if kind == KindTask && mark == Done {
			if err := s.tick(ctx, tx, p, key, true); err != nil {
				return err
			}
		}
		row, err := store.New(tx).PutMark(ctx, store.PutMarkParams{ItemKey: key, Mark: mark, Until: until})
		if err != nil {
			return err
		}
		out = Mark{Mark: row.Mark, Until: row.Until}
		changes := map[string]any{"mark": mark}
		if until != nil {
			changes["until"] = until.UTC().Format(time.RFC3339)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "today.marked", EntityType: "today_row", EntityID: key, Changes: changes})
	})
	return out, err
}

// Unmark undoes the user's mark on a row: it comes back (a task ticked off
// from the list is open again). Nothing to undo is not an error.
func (s *Service) Unmark(ctx context.Context, p authz.Principal, key string) error {
	kind, err := CheckMark(key, Done)
	if err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).DeleteMarks(ctx, []string{key})
		if err != nil || len(rows) == 0 {
			return err
		}
		if kind == KindTask && rows[0].Mark == Done {
			if err := s.tick(ctx, tx, p, key, false); err != nil {
				return err
			}
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "today.unmarked", EntityType: "today_row", EntityID: key,
			Changes: map[string]any{"mark": rows[0].Mark}})
	})
}

// tick ticks the task a row is about off or back on.
func (s *Service) tick(ctx context.Context, tx pgx.Tx, p authz.Principal, key string, done bool) error {
	if !p.Can(api.PermissionAutomationsTasksUpdate) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "You cannot tick tasks off.")
	}
	ok, err := s.src.TickTask(ctx, tx, p.UserID, strings.TrimPrefix(key, KindTask+":"), done)
	if err == nil && !ok {
		return apperr.NotFound("task")
	}
	return err
}
