package pipeline

// What reports read of a whole company: its applications of a period, and
// what first happened in one. Always in single reads, matched here and never
// joined in the database: it may take the company to have a handful of
// applications just after an import has brought years of them, and joined, it
// then compares every one with every move (1.285.0).

import (
	"context"
	"errors"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
)

// ErrTooManyMoves is returned when a period holds more moves than one read
// takes (MaxReportMoves): the caller asks for a shorter period instead of
// counting a part of them.
var ErrTooManyMoves = errors.New("pipeline: too many moves in the period")

// MaxReportMoves is the most stage moves or applications one report read
// takes (the queries' LIMIT; an agency's from JobAdder are some 80,000,
// 1.285.0).
const MaxReportMoves = 200000

// Fact is an application as reports count it: every stage it has been at, in
// order, and where it came from.
type Fact struct {
	ID, JobID, CandidateID string
	Channel                *string
	CreatedAt              time.Time
	Stages                 []string
	Categories             []string // the category of each of Stages ("": not recorded)
}

// Facts returns the applications created in [from, to), in the caller's
// transaction (ErrTooManyMoves over MaxReportMoves of them).
func (m *Module) Facts(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Fact, error) {
	q := store.New(tx)
	apps, err := q.ApplicationsCreatedBetween(ctx, store.ApplicationsCreatedBetweenParams{FromTime: from, ToTime: to})
	if err != nil {
		return nil, err
	}
	if len(apps) >= MaxReportMoves {
		return nil, ErrTooManyMoves
	}
	ids := make([]string, len(apps))
	for i, a := range apps {
		ids[i] = a.ID
	}
	rows, err := q.StagesOfApplications(ctx, ids)
	if err != nil {
		return nil, err
	}
	stages := make(map[string]store.StagesOfApplicationsRow, len(rows))
	for _, r := range rows {
		stages[r.ApplicationID] = r
	}
	out := make([]Fact, 0, len(apps))
	for _, a := range apps {
		if r, ok := stages[a.ID]; ok {
			out = append(out, Fact{ID: a.ID, JobID: a.JobOrderID, CandidateID: a.CandidateID, Channel: a.Channel, CreatedAt: a.CreatedAt, Stages: r.Stages, Categories: r.Categories})
		}
	}
	return out, nil
}

// PlacedFact is an application's first move to placed.
type PlacedFact struct {
	ID, JobID           string
	CreatedAt, PlacedAt time.Time
}

// FirstPlaced returns the applications first placed in [from, to), in the
// caller's transaction.
func (m *Module) FirstPlaced(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]PlacedFact, error) {
	at, err := firstMovesTo(ctx, tx, Placed, from, to)
	if err != nil {
		return nil, err
	}
	before, err := store.New(tx).MovedToBefore(ctx, store.MovedToBeforeParams{ApplicationIds: slices.Collect(maps.Keys(at)), Stage: Placed, Before: from})
	if err != nil {
		return nil, err
	}
	for _, id := range before {
		delete(at, id)
	}
	apps, err := store.New(tx).ApplicationsNow(ctx, slices.Collect(maps.Keys(at)))
	if err != nil {
		return nil, err
	}
	out := make([]PlacedFact, len(apps))
	for i, a := range apps {
		out[i] = PlacedFact{ID: a.ID, JobID: a.JobOrderID, CreatedAt: a.CreatedAt, PlacedAt: at[a.ID]}
	}
	return out, nil
}

// JobFirst is when something first happened on a job.
type JobFirst struct {
	JobID string
	At    time.Time
}

// FirstSubmitted returns the jobs whose first CV was sent (their first move
// to submitted) in [from, to), in the caller's transaction.
func (m *Module) FirstSubmitted(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]JobFirst, error) {
	return m.firstOnJobs(ctx, tx, Submitted, from, to)
}

// FirstPlacedJobs returns the jobs whose first placement (the first move to
// placed on any of their applications) was in [from, to), in the caller's
// transaction.
func (m *Module) FirstPlacedJobs(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]JobFirst, error) {
	return m.firstOnJobs(ctx, tx, Placed, from, to)
}

// firstOnJobs returns the jobs with their first move to stage, on any of
// their applications, in [from, to).
func (m *Module) firstOnJobs(ctx context.Context, tx pgx.Tx, stage string, from, to time.Time) ([]JobFirst, error) {
	at, err := firstMovesTo(ctx, tx, stage, from, to)
	if err != nil {
		return nil, err
	}
	apps, err := store.New(tx).ApplicationsNow(ctx, slices.Collect(maps.Keys(at)))
	if err != nil {
		return nil, err
	}
	first := map[string]time.Time{}
	for _, a := range apps {
		if t, ok := first[a.JobOrderID]; !ok || at[a.ID].Before(t) {
			first[a.JobOrderID] = at[a.ID]
		}
	}
	jobs := slices.Sorted(maps.Keys(first))
	before, err := m.JobsMovedToBefore(ctx, tx, stage, jobs, from)
	if err != nil {
		return nil, err
	}
	out := make([]JobFirst, 0, len(jobs))
	for _, id := range jobs {
		if !before[id] {
			out = append(out, JobFirst{JobID: id, At: first[id]})
		}
	}
	return out, nil
}

// JobsMovedToBefore returns those of some jobs with a move to stage before
// an instant (e.g. a CV sent before a report's period), in the caller's
// transaction.
func (m *Module) JobsMovedToBefore(ctx context.Context, tx pgx.Tx, stage string, jobIDs []string, before time.Time) (map[string]bool, error) {
	out := map[string]bool{}
	if len(jobIDs) == 0 {
		return out, nil
	}
	apps, err := store.New(tx).ApplicationsOnJobs(ctx, jobIDs)
	if err != nil {
		return nil, err
	}
	jobOf := make(map[string]string, len(apps))
	for _, a := range apps {
		jobOf[a.ID] = a.JobOrderID
	}
	moved, err := store.New(tx).MovedToBefore(ctx, store.MovedToBeforeParams{ApplicationIds: slices.Collect(maps.Keys(jobOf)), Stage: stage, Before: before})
	for _, id := range moved {
		out[jobOf[id]] = true
	}
	return out, err
}

// firstMovesTo returns the applications moved to stage in [from, to), each
// with its first move there in it (ErrTooManyMoves over MaxReportMoves).
func firstMovesTo(ctx context.Context, tx pgx.Tx, stage string, from, to time.Time) (map[string]time.Time, error) {
	rows, err := store.New(tx).FirstMovesTo(ctx, store.FirstMovesToParams{Stage: stage, FromTime: from, ToTime: to})
	if err != nil {
		return nil, err
	}
	if len(rows) >= MaxReportMoves {
		return nil, ErrTooManyMoves
	}
	out := make(map[string]time.Time, len(rows))
	for _, r := range rows {
		out[r.ApplicationID] = r.FirstAt
	}
	return out, nil
}

// applicationsNow returns the applications some moves are of, by id: those
// the caller sees (none in the Bin).
func applicationsNow[Move any](ctx context.Context, tx pgx.Tx, moves []Move, id func(Move) string) (map[string]store.ApplicationsNowRow, error) {
	ids := make([]string, len(moves))
	for i, m := range moves {
		ids[i] = id(m)
	}
	slices.Sort(ids)
	rows, err := store.New(tx).ApplicationsNow(ctx, slices.Compact(ids))
	out := make(map[string]store.ApplicationsNowRow, len(rows))
	for _, r := range rows {
		out[r.ID] = r
	}
	return out, err
}
