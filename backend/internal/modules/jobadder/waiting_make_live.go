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
	Stays   int            // chosen, but their company or job is left out
}

// CheckMakeLive is what making only the records chosen live would bring in.
func (s *Service) CheckMakeLive(ctx context.Context, p authz.Principal, c WaitingChosen) (MakeLiveCheck, error) {
	var out MakeLiveCheck
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		ids, err := s.chosenOf(ctx, tx, q, c, false)
		if err != nil {
			return err
		}
		out.Count = len(ids)
		alone, stays, err := makeLiveWith(ctx, q, ids, false)
		if err != nil {
			return err
		}
		out.Goes = countKinds(alone, stays)
		for _, id := range ids {
			if stays[id] {
				out.Stays++
			}
		}
		out.WithAll = out.Goes
		if c.Entity == "companies" || c.Entity == "jobs" {
			all, stays, err := makeLiveWith(ctx, q, ids, true)
			if err != nil {
				return err
			}
			out.WithAll = countKinds(all, stays)
		}
		return nil
	})
	return out, err
}

// makeLiveWith are the records that go live with the ones given (they too),
// by id with their kind, and those of them that would stay in the archive.
func makeLiveWith(ctx context.Context, q *store.Queries, ids []string, withAll bool) (map[string]string, map[string]bool, error) {
	rows, err := q.JobadderMakeLiveWith(ctx, store.JobadderMakeLiveWithParams{Ids: ids, WithAll: withAll})
	kinds, stays := make(map[string]string, len(rows)), map[string]bool{}
	for _, r := range rows {
		kinds[r.ID] = r.Entity
		if r.Stays {
			stays[r.ID] = true
		}
	}
	return kinds, stays, err
}

// countKinds counts what goes live by kind, without what stays.
func countKinds(kinds map[string]string, stays map[string]bool) map[string]int {
	n := map[string]int{}
	for id, entity := range kinds {
		if !stays[id] {
			n[entity]++
		}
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
	kinds, stays, err := makeLiveWith(ctx, q, ids, withAll)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(kinds))
	for id := range kinds {
		if !stays[id] {
			out = append(out, id)
		}
	}
	if len(out) == 0 {
		return nil, apperr.New(api.ErrorCodeJOBADDERNOTWAITING,
			"What these belong to is left out of Make live, so nothing would go live. Put their company or job back first.").WithDetail("count", len(ids))
	}
	return out, nil
}
