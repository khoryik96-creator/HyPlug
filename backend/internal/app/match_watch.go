package app

// Bola's alerts (1.218.0): the matching module checks the open and on-hold
// jobs every hour for new possible candidates, as each job's owner, and the
// owner's Today list shows who was found. These adapters are where the
// jobs, identity, matching and today modules meet.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type matchWatch struct{ m *Modules }

func (w matchWatch) Watched(ctx context.Context, tx pgx.Tx, limit int) ([]matching.WatchedJob, error) {
	jobs, err := w.m.Jobs.Watched(ctx, tx, limit, nil)
	out := make([]matching.WatchedJob, len(jobs))
	for i, j := range jobs {
		out[i] = matching.WatchedJob{ID: j.ID, OwnerID: j.OwnerID, Status: j.Status}
	}
	return out, err
}

func (w matchWatch) ActAs(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error) {
	return w.m.Identity.PrincipalFor(ctx, tx, userID)
}

func (a todaySources) PossibleMatches(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]today.JobMatches, error) {
	jobs, err := a.m.Jobs.Watched(ctx, tx, todayJobs, []string{userID})
	if err != nil || len(jobs) == 0 {
		return nil, err
	}
	ids := make([]string, len(jobs))
	for i, j := range jobs {
		ids[i] = j.ID
	}
	return foundForJobs(a.m.Matching.NewMatches(ctx, tx, ids, since))
}

// CallAgain is who is worth a call again for the user's open jobs (not
// those on hold: nobody is called for them now).
func (a todaySources) CallAgain(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]today.JobMatches, error) {
	jobs, err := a.m.Jobs.Watched(ctx, tx, todayJobs, []string{p.UserID})
	if err != nil {
		return nil, err
	}
	var ids []string
	for _, j := range jobs {
		if j.Status == "open" {
			ids = append(ids, j.ID)
		}
	}
	return foundForJobs(a.m.Matching.CallAgainFor(ctx, tx, p, ids))
}

func foundForJobs(found []matching.JobMatches, err error) ([]today.JobMatches, error) {
	out := make([]today.JobMatches, len(found))
	for i, f := range found {
		out[i] = today.JobMatches{JobID: f.JobID, At: f.Newest, People: make([]today.Named, len(f.Candidates))}
		for k, c := range f.Candidates {
			out[i].People[k] = today.Named{ID: c.ID, Name: c.Name}
		}
	}
	return out, err
}

// watchForMatches queues each company's hourly check for new possible
// candidates (those with an open or on-hold job), unless one waits, and
// the learning from the AI's scores once it is due.
func watchForMatches(ctx context.Context, m *Modules) (int, error) {
	tenants, err := m.Jobs.WatchedTenants(ctx)
	if err != nil {
		return 0, err
	}
	queued := 0
	for _, id := range tenants {
		ok, err := m.Matching.ScheduleWatch(ctx, id)
		if err != nil {
			return queued, err
		}
		if ok {
			queued++
		}
		if _, err := m.Matching.ScheduleLearning(ctx, id); err != nil {
			return queued, err
		}
	}
	return queued, nil
}

// Arrived is when each candidate was added or last sent a CV, whichever is later.
func (w matchWatch) Arrived(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]time.Time, error) {
	added, err := w.m.Candidates.AddedAt(ctx, tx, candidateIDs)
	if err != nil {
		return nil, err
	}
	cvs, err := w.m.Documents.NewestCVAddedAt(ctx, tx, candidateIDs)
	if err != nil {
		return nil, err
	}
	for id, at := range cvs {
		if a, ok := added[id]; ok && at.After(a) {
			added[id] = at
		}
	}
	return added, nil
}
