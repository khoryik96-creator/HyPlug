package jobadder

// Making live only some of what waits (1.271.0): records chosen on the
// Waiting list, as they are chosen to be left out. What one hangs off comes
// with it when that waits too (a contact's company, a job's company and
// contact, a placement's job), as nothing can go live without it; what hangs
// off one comes only when asked for (WithAll). The rest goes on waiting, and
// an import held stays held: only a Make live of everything ends that. The
// records are kept with the run (00361), found once as it is asked for.

import (
	"context"
	"maps"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// MakeLiveCheck is what making only the records chosen live brings in.
type MakeLiveCheck struct {
	Count   int            // the records chosen
	Goes    map[string]int // by kind: they, and what they hang off
	WithAll map[string]int // the same with all that waits with the companies or jobs chosen
	Stays   map[string]int // of the records chosen, those that would stay in the archive, by why
}

// CheckMakeLive is what making only the records chosen live would bring in.
func (s *Service) CheckMakeLive(ctx context.Context, p authz.Principal, c WaitingChosen) (MakeLiveCheck, error) {
	out := MakeLiveCheck{Stays: map[string]int{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		ids, err := s.chosenOf(ctx, tx, q, c, false)
		if err != nil {
			return err
		}
		out.Count = len(ids)
		g := goingLive{s: s, tx: tx, q: q, read: map[string]Waiting{}, asked: map[string]bool{}}
		picked, all, err := g.start(ctx, ids, c.Entity == "companies" || c.Entity == "jobs")
		if err != nil {
			return err
		}
		for _, w := range picked {
			if w.Stays != "" {
				out.Stays[w.Stays]++
			}
		}
		goes, err := g.with(ctx, picked)
		if err != nil {
			return err
		}
		out.Goes = countKinds(goes)
		goes, err = g.with(ctx, all)
		out.WithAll = countKinds(goes)
		return err
	})
	return out, err
}

// countKinds counts what goes live by kind.
func countKinds(goes map[string]string) map[string]int {
	n := map[string]int{}
	for _, entity := range goes {
		n[entity]++
	}
	return n
}

// chosenToMakeLive are the ids a release of only some records is for: those
// chosen and what goes with them. Refused when all of them would stay.
func (s *Service) chosenToMakeLive(ctx context.Context, tx pgx.Tx, q *store.Queries, c WaitingChosen, withAll bool) ([]string, error) {
	ids, err := s.chosenOf(ctx, tx, q, c, false)
	if err != nil {
		return nil, err
	}
	g := goingLive{s: s, tx: tx, q: q, read: map[string]Waiting{}, asked: map[string]bool{}}
	_, all, err := g.start(ctx, ids, withAll)
	if err != nil {
		return nil, err
	}
	goes, err := g.with(ctx, all)
	if err != nil {
		return nil, err
	}
	if len(goes) == 0 {
		return nil, apperr.New(api.ErrorCodeJOBADDERNOTWAITING,
			"Nothing would go live: all of these stay in the archive. The Waiting list says why beside each one.").WithDetail("count", len(ids))
	}
	return slices.Sorted(maps.Keys(goes)), nil
}

// goingLive works out what goes live with some records. Each is read once,
// with why it would stay in the archive (as the Waiting list says it).
type goingLive struct {
	s     *Service
	tx    pgx.Tx
	q     *store.Queries
	read  map[string]Waiting // the waiting ones read, by kind and JobAdder id
	asked map[string]bool    // those looked for, waiting or not
}

func waitingKey(entity, jobadderID string) string { return entity + "/" + jobadderID }

// makeLiveBatch is how many records are read at a time.
const makeLiveBatch = 1000

// put reads records (their ids and kinds are given), with why each would
// stay. An archive has tens of thousands, and Make live may be asked for
// all of them: each part is read by itself, and of a record only what
// goingLive needs is kept.
func (g *goingLive) put(ctx context.Context, items []Waiting) error {
	for batch := range slices.Chunk(items, makeLiveBatch) {
		ids := make([]string, len(batch))
		for i, w := range batch {
			ids[i] = w.ID
		}
		rows, err := g.q.JobadderRecordTexts(ctx, ids)
		if err != nil {
			return err
		}
		says := make(map[string]string, len(rows))
		for _, r := range rows {
			says[r.ID] = r.Record
		}
		read := make([]Waiting, len(batch))
		for i, w := range batch {
			read[i] = ReadWaiting(w.Entity, w.JobadderID, []byte(says[w.ID]))
			read[i].ID = w.ID
		}
		if _, err := g.s.lookAhead(ctx, g.tx, g.q, read); err != nil {
			return err
		}
		for i, w := range read {
			batch[i] = Waiting{ID: w.ID, Entity: w.Entity, JobadderID: w.JobadderID, Stays: w.Stays,
				companyRef: Ref{ID: w.companyRef.ID}, contactRef: Ref{ID: w.contactRef.ID}, jobRef: Ref{ID: w.jobRef.ID}}
			g.read[waitingKey(w.Entity, w.JobadderID)] = batch[i]
		}
	}
	return nil
}

// start reads the records chosen (picked), and with all that waits with
// them (all; the same without withAll).
func (g *goingLive) start(ctx context.Context, ids []string, withAll bool) (picked, all []Waiting, err error) {
	rows, err := g.q.JobadderWaitingWith(ctx, store.JobadderWaitingWithParams{Ids: ids, WithAll: withAll})
	if err != nil {
		return nil, nil, err
	}
	all = make([]Waiting, len(rows))
	for i, r := range rows {
		all[i] = Waiting{ID: r.ID, Entity: r.Entity, JobadderID: r.JobadderID}
	}
	if err := g.put(ctx, all); err != nil {
		return nil, nil, err
	}
	for i, r := range rows {
		if r.Picked {
			picked = append(picked, all[i])
		}
	}
	return picked, all, nil
}

// with are the ids (and kinds) of what goes live with these: they, unless
// they stay, and of those that go what they hang off that waits too. What
// hangs off nothing that goes is never brought in by one that stays.
func (g *goingLive) with(ctx context.Context, first []Waiting) (map[string]string, error) {
	goes := map[string]string{}
	for next := first; len(next) > 0; {
		named := map[string]idSet{"companies": {}, "contacts": {}, "jobs": {}}
		for _, w := range next {
			if w.Stays != "" || goes[w.ID] != "" {
				continue
			}
			goes[w.ID] = w.Entity
			switch w.Entity {
			case "placements": // its company is its job's
				named["jobs"].add(w.jobRef.ID)
			case "jobs":
				named["companies"].add(w.companyRef.ID)
				named["contacts"].add(w.contactRef.ID)
			case "contacts":
				named["companies"].add(w.companyRef.ID)
			}
		}
		next = nil
		for _, entity := range []string{"jobs", "contacts", "companies"} {
			found, err := g.waiting(ctx, entity, named[entity])
			if err != nil {
				return nil, err
			}
			next = append(next, found...)
		}
	}
	return goes, nil
}

// waiting are the waiting records of a kind with these JobAdder ids.
func (g *goingLive) waiting(ctx context.Context, entity string, ids idSet) ([]Waiting, error) {
	var ask []string
	for id := range ids {
		key := waitingKey(entity, id)
		if _, had := g.read[key]; !had && !g.asked[key] {
			ask = append(ask, id)
			g.asked[key] = true
		}
	}
	if len(ask) > 0 {
		rows, err := g.q.JobadderWaitingNamed(ctx, store.JobadderWaitingNamedParams{Entity: entity, JobadderIds: ask})
		if err != nil {
			return nil, err
		}
		items := make([]Waiting, len(rows))
		for i, r := range rows {
			items[i] = Waiting{ID: r.ID, Entity: entity, JobadderID: r.JobadderID}
		}
		if err := g.put(ctx, items); err != nil {
			return nil, err
		}
	}
	var out []Waiting
	for id := range ids {
		if w, ok := g.read[waitingKey(entity, id)]; ok {
			out = append(out, w)
		}
	}
	return out, nil
}
