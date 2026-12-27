package today

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today/internal/store"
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
	Done                          []Entry // finished today, newest first: at most DoneShown
	DoneToday, TotalToday, PutOff int
	AsOf                          time.Time
}

// List is the user's Today list, best first and cut to Shown rows. category
// and kinds (when not empty) keep only those rows before the cut; the counts
// are always those of the whole list. What was finished today is listed for
// the whole list only (not for some kinds: Bola's nudges).
func (s *Service) List(ctx context.Context, p authz.Principal, category string, kinds []string) (List, error) {
	now := s.now()
	out := List{AsOf: now}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		made, err := s.made(ctx, tx, p, now, nil)
		if err != nil {
			return err
		}
		items := made.shown(now, s.zone)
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
		done, err := s.finishedSince(ctx, tx, p, dayStart)
		if err != nil {
			return err
		}
		if len(kinds) == 0 {
			if out.Done, err = s.entries(ctx, tx, p, now, done[:min(len(done), DoneShown)], made); err != nil {
				return err
			}
		}
		putOff, err := store.New(tx).PutOffCount(ctx, store.PutOffCountParams{DayStart: dayStart, Tomorrow: tomorrow})
		if err != nil {
			return err
		}
		out.DoneToday, out.PutOff = len(done), int(putOff)
		out.TotalToday = out.DoneToday + out.Counts.All
		return nil
	})
	return out, err
}

// made is rows as built, before the user's marks hide some of them.
type made struct {
	items []Item
	marks map[string]Mark
	ticks bool // whether the user ticks tasks off
}

// made builds the user's rows of these kinds (none given: every kind), with
// their marks on them.
func (s *Service) made(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, o only) (made, error) {
	in, err := s.gather(ctx, tx, p, now, o)
	if err != nil {
		return made{}, err
	}
	out := made{items: Build(in, now, s.zone), ticks: in.May.TickTasks}
	keys := make([]string, len(out.items))
	for i, it := range out.items {
		keys[i] = it.Key
	}
	rows, err := store.New(tx).MarksFor(ctx, keys)
	if err != nil {
		return made{}, err
	}
	out.marks = make(map[string]Mark, len(rows))
	for _, r := range rows {
		out.marks[r.ItemKey] = Mark{Mark: r.Mark, Until: r.Until, Fact: r.FactAt, At: r.MarkedAt}
	}
	return out, nil
}

// shows reports whether a row is on the list with its mark, if any.
func (m made) shows(it Item, now time.Time) bool {
	mark, marked := m.marks[it.Key]
	return Shows(it, mark, marked, now, m.ticks)
}

// shown is the rows on the list, best first.
func (m made) shown(now time.Time, loc *time.Location) []Item {
	items := make([]Item, 0, len(m.items))
	for _, it := range m.items {
		if m.shows(it, now) {
			items = append(items, it)
		}
	}
	Rank(items, Day(now, loc), loc)
	return fewAtOnce(items)
}

// row is a built row by its key.
func (m made) row(key string) (Item, bool) {
	i := slices.IndexFunc(m.items, func(it Item) bool { return it.Key == key })
	if i < 0 {
		return Item{}, false
	}
	return m.items[i], true
}

// items is the user's list as shown: without the rows they marked done,
// later or stop, best first.
func (s *Service) items(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time) ([]Item, error) {
	m, err := s.made(ctx, tx, p, now, nil)
	return m.shown(now, s.zone), err
}
