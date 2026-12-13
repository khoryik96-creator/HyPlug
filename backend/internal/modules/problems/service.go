package problems

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/problems/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ratelimit"
)

// Service holds the problems use cases.
type Service struct {
	pool    *pgxpool.Pool
	limiter *ratelimit.Limiter // sightings per person (PerMinute, PerDay)
	version func() string      // the version the server runs
}

// Problem is one problem as kept.
type Problem struct {
	ID, Kind, Message, Route, Version, Detail string
	Times, People                             int
	FirstSeen, LastSeen                       time.Time
	IsNew                                     bool
}

// List is the problems, those new since Version first.
type List struct {
	Version                string
	NewProblems, NewPeople int
	Items                  []Problem
}

// Record keeps one sighting by p (cleaned first): counted on its problem, or
// a new problem. It reports false, keeping nothing, over the limits: more
// than PerMinute or PerDay from p, or a new problem when p added
// NewPerPersonPerDay today or the company keeps KeptPerCompany.
func (s *Service) Record(ctx context.Context, p authz.Principal, raw Sighting, c *Companion) (bool, error) {
	if p.TenantID == "" || p.UserID == "" || !s.limiter.Allow(p.TenantID+"/"+p.UserID) {
		return false, nil
	}
	sighting := Clean(raw, c)
	signature, fingerprint := Keys(sighting)
	recorded := false
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		id, err := q.SeeProblemAgain(ctx, store.SeeProblemAgainParams{Message: sighting.Message, Detail: sighting.Detail, Fingerprint: fingerprint})
		switch {
		case err == nil:
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		default:
			room, err := q.ProblemRoom(ctx)
			if err != nil {
				return err
			}
			if room.ByPerson >= NewPerPersonPerDay || room.Kept >= KeptPerCompany {
				return nil // over the limits: not kept
			}
			row, err := q.InsertProblem(ctx, store.InsertProblemParams{Fingerprint: fingerprint, Signature: signature, Kind: sighting.Kind,
				Message: sighting.Message, Route: sighting.Route, Version: sighting.Version, Detail: sighting.Detail})
			if err != nil {
				return err
			}
			id = row.ID
			if row.Inserted { // the audit says which, never what
				if err := audit.Record(ctx, tx, audit.Entry{Action: "problem.recorded", EntityType: "problem", EntityID: id}); err != nil {
					return err
				}
			}
		}
		recorded = true
		return q.AddProblemPerson(ctx, id)
	})
	return recorded && err == nil, err
}

// List returns the company's problems, those new since the server's version first.
func (s *Service) List(ctx context.Context, p authz.Principal) (List, error) {
	out := List{Version: s.version()}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		rows, err := q.ListProblems(ctx, out.Version)
		if err != nil {
			return err
		}
		out.Items = make([]Problem, len(rows))
		for i, r := range rows {
			out.Items[i] = Problem{ID: r.ID, Kind: r.Kind, Message: r.Message, Route: r.Route, Version: r.Version, Detail: r.Detail,
				Times: int(r.Times), People: int(r.People), FirstSeen: r.FirstSeen, LastSeen: r.LastSeen, IsNew: r.IsNew}
		}
		n, err := q.ProblemsNewSince(ctx, out.Version)
		out.NewProblems, out.NewPeople = int(n.Problems), int(n.People)
		return err
	})
	return out, err
}

// Prune deletes, in every company, the problems not seen for Keep (each
// with its audit entry); it returns how many.
func (s *Service) Prune(ctx context.Context) (int, error) {
	total := 0
	for {
		n, err := store.New(s.pool).PruneProblems(ctx, Keep.Seconds())
		if err != nil {
			return total, err
		}
		total += int(n)
		if n < 5000 { // one batch at a time, so no long lock
			return total, nil
		}
	}
}
