package matching

// Bola's alerts (1.218.0): every hour the worker checks each company's open
// and on-hold jobs for new possible candidates, as each job's owner (so it
// finds only who they may see), and notes those found as a strong or good
// match once each. Only someone added to HyPlug, or with a new CV, since the
// job's first full check is new for it: anyone else found (there all along,
// however the ranking shifts) is noted with no alert. The owner's Today list
// shows the new ones (NewMatches).

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const (
	watchJobs   = 500              // open and on-hold jobs looked at, the most recently changed first
	watchPerRun = 25               // checked in one run (the rest in the next hours)
	watchAgain  = 50 * time.Minute // a job is checked again after this
)

// WatchedJob is an open or on-hold job, its owner ("" when none) and its
// status (open, on_hold).
type WatchedJob struct{ ID, OwnerID, Status string }

// Watch is what the hourly check reads from other modules, in the
// caller's transaction. Nil: no check.
type Watch interface {
	// Watched returns the open and on-hold jobs, the most recently changed first (jobs).
	Watched(ctx context.Context, tx pgx.Tx, limit int) ([]WatchedJob, error)
	// ActAs returns a user as they are signed in (identity); false when
	// they cannot sign in (removed, suspended).
	ActAs(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error)
	// Arrived returns when each candidate was added or last sent a CV,
	// whichever is later (candidates, documents; missing ones left out).
	Arrived(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]time.Time, error)
}

// UseWatch turns the hourly check on (internal/app wires it).
func (m *Module) UseWatch(w Watch) { m.service.watcher = w }

// ScheduleWatch queues a company's check unless one is already waiting
// or running. Called by the worker's hourly upkeep.
func (m *Module) ScheduleWatch(ctx context.Context, tenantID string) (bool, error) {
	queued := false
	err := database.InTx(ctx, m.service.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindMatchWatch}, "watch", string(api.MatchWatchJobWatchJobs))
		if err != nil || active {
			return err
		}
		_, err = jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindMatchWatch, api.MatchWatchJob{Watch: api.MatchWatchJobWatchJobs})
		queued = err == nil
		return err
	})
	return queued, err
}

// OutsideJobHandlers run the check outside a transaction: each job is
// checked in its own, as its owner; so does learning from the AI's scores.
func (m *Module) OutsideJobHandlers() jobqueue.OutsideHandlers {
	return jobqueue.OutsideHandlers{api.JobKindMatchWatch: m.service.watch, api.JobKindMatchLearn: m.service.learn}
}

// dueJob is a job to check and who it is checked as.
type dueJob struct {
	id    string
	open  bool // open, not on hold: the AI checks its top possible candidates by itself (1.252.0)
	as    authz.Principal
	since *time.Time // its first full check (nil: this is it, and who is found is noted with no alert)
}

// watch checks the company's jobs due a check. A job that cannot be
// checked as its owner (none, or they may not find candidates), or not
// fully yet (no text, the job still being read by meaning), waits an hour,
// its first full check still to come.
func (s *Service) watch(ctx context.Context, job jobqueue.Job) error {
	if s.watcher == nil {
		return nil
	}
	var due []dueJob
	var skipped []string
	err := database.InTx(ctx, s.pool, authz.System(job.TenantID), func(tx pgx.Tx) error {
		jobs, err := s.watcher.Watched(ctx, tx, watchJobs)
		if err != nil {
			return err
		}
		ids := make([]string, len(jobs))
		for i, j := range jobs {
			ids[i] = j.ID
		}
		rows, err := store.New(tx).WatchCheckedAt(ctx, ids)
		if err != nil {
			return err
		}
		checked, baselined := make(map[string]time.Time, len(rows)), map[string]*time.Time{}
		for _, r := range rows {
			checked[r.JobID], baselined[r.JobID] = r.CheckedAt, r.BaselinedAt
		}
		for _, j := range DueForWatch(jobs, checked, s.now(), watchPerRun) {
			p, ok, err := s.actAs(ctx, tx, j.OwnerID)
			if err != nil {
				return err
			}
			if !ok || s.mayFind(p) != nil || !p.Can(api.PermissionJobsRead) {
				skipped = append(skipped, j.ID)
				continue
			}
			due = append(due, dueJob{id: j.ID, open: j.Status == "open", as: p, since: baselined[j.ID]})
		}
		for _, id := range skipped {
			if err := store.New(tx).MarkWatched(ctx, store.MarkWatchedParams{JobID: id}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	var failed error
	for _, d := range due {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err := database.InTx(ctx, s.pool, d.as, func(tx pgx.Tx) error { return s.watchJob(ctx, tx, d) })
		var ae *apperr.Error
		if err != nil && errors.As(err, &ae) && ae.Code == api.ErrorCodeNOTFOUND {
			err = nil // gone, or no longer theirs to see
		}
		failed = errors.Join(failed, err) // the others are still checked; the run is tried again
	}
	return failed
}

func (s *Service) actAs(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error) {
	if userID == "" {
		return authz.Principal{}, false, nil
	}
	return s.watcher.ActAs(ctx, tx, userID)
}

// watchJob notes who a job's possible candidates now find as a strong or
// good match, once each, in the owner's transaction: as new only those who
// arrived (were added, or sent a CV) since the job's first full check.
// Without the meaning model the AI check's strong fits are still noted;
// the arrival rule keeps everyone already there from counting as new once
// a model comes.
func (s *Service) watchJob(ctx context.Context, tx pgx.Tx, d dueJob) error {
	q := store.New(tx)
	// The best by meaning, who are alerted: only so many are listed, and in
	// the learned order one of them may come after those.
	possible, err := s.suggestIn(ctx, tx, d.as, d.id, byFixedRules)
	if err != nil {
		return err
	}
	if possible.NeedsText || (possible.Meaning != nil && possible.Meaning.Status == api.MeaningOutcomeStatusReading) {
		// No text to match on, or the job is being read by meaning:
		// checked again in an hour, its first full check still to come.
		return q.MarkWatched(ctx, store.MarkWatchedParams{JobID: d.id})
	}
	if err := s.autoCheckJob(ctx, tx, d); err != nil {
		return err
	}
	var known []string // there all along
	if found := Alertable(possible.Items); len(found) > 0 {
		arrived, err := s.watcher.Arrived(ctx, tx, found)
		if err != nil {
			return err
		}
		var fresh []string
		fresh, known = NewSince(found, arrived, d.since)
		for _, batch := range []struct {
			ids      []string
			baseline bool
		}{{fresh, false}, {known, true}} {
			if len(batch.ids) == 0 {
				continue
			}
			if _, err := q.AddMatchAlerts(ctx, store.AddMatchAlertsParams{JobID: d.id, CandidateIds: batch.ids, Baseline: batch.baseline}); err != nil {
				return err
			}
		}
	}
	if d.open { // on hold: nobody to call for now
		if err := s.noteCallAgain(ctx, tx, d.id, known, possible); err != nil {
			return err
		}
	}
	return q.MarkWatched(ctx, store.MarkWatchedParams{JobID: d.id, Baselined: true})
}

// NewSince splits who was found into those new for a job (arrived after its
// first full check) and those already there (arrived before, or when not
// known); on the first check (since nil) everyone was already there.
func NewSince(found []string, arrived map[string]time.Time, since *time.Time) (fresh, known []string) {
	for _, id := range found {
		if at, ok := arrived[id]; since != nil && ok && at.After(*since) {
			fresh = append(fresh, id)
		} else {
			known = append(known, id)
		}
	}
	return fresh, known
}

// DueForWatch picks the jobs to check now, at most limit: those never
// checked first (in the order given), then the longest unchecked; a job
// checked within watchAgain waits.
func DueForWatch(jobs []WatchedJob, checked map[string]time.Time, now time.Time, limit int) []WatchedJob {
	var never, old []WatchedJob
	for _, j := range jobs {
		at, ok := checked[j.ID]
		switch {
		case !ok:
			never = append(never, j)
		case now.Sub(at) >= watchAgain:
			old = append(old, j)
		}
	}
	slices.SortStableFunc(old, func(a, b WatchedJob) int { return checked[a.ID].Compare(checked[b.ID]) })
	out := append(never, old...)
	return out[:min(len(out), limit)]
}

// StrongFit is the AI's score from which a checked candidate is worth an
// alert (1.252.0).
const StrongFit = 70

// farOff: the level and function guard pushed them well down (three or
// more levels from the job, or another job function), not just a step or two.
func farOff(it Suggestion) bool { return it.Mismatch != nil && farDown(it.pushed) }

// Alertable is who of a job's possible candidates is worth telling the
// owner about: checked by the AI as a strong fit (70 or more), or, not
// checked, found by meaning as a strong or good match at the job's level and
// function (not three or more levels away, nor another function); not
// anyone the client turned down before. The AI's reading
// stands over meaning's: someone it judged under 70 is not alerted.
func Alertable(items []Suggestion) []string {
	out := []string{}
	for _, it := range items {
		if it.TurnedDown != nil {
			continue
		}
		byMeaning := it.Scope == nil && !farOff(it) && it.Why != nil && goodFit(*it.Why)
		byAI := it.Scope != nil && it.Scope.Fit >= StrongFit
		if byMeaning || byAI {
			out = append(out, it.CandidateID)
		}
	}
	return out
}
