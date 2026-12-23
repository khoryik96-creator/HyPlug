package jobadder

// Bring in all's job (bring_all.go): a slice of the run, at most half a
// minute, then the same job again after whatever else waits. It is the
// lowest rank of the core queue and one person at a time; it ends its slice
// after any person when someone's own work waits for a free slot, and stands
// aside while a batch of 200 runs, or an import writes people, notes and
// files (importing.go). A server update ends it after the person
// being done, and it goes on by itself; a kill loses only that person's
// transaction, and the job is taken up again when its lease is over.
// Each slice has a number: one whose job was taken over writes nothing more.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// BringAllLimits are how a run goes about it (tests set their own).
type BringAllLimits struct {
	Slice     time.Duration          // the longest slice
	People    int                    // the most people a slice does
	GiveUp    time.Duration          // the virus scanner away this long pauses the run
	KeepFree  int64                  // bytes that have to stay free on the disk
	Free      func(dir string) int64 // free bytes where dir is (-1: not known)
	OthersFor time.Duration          // someone's own work waiting this long for a slot ends the slice
}

func bringAllLimits() BringAllLimits {
	return BringAllLimits{Slice: 30 * time.Second, People: 2000, GiveUp: 30 * time.Minute, KeepFree: keepFree, Free: freeBytes, OthersFor: 700 * time.Millisecond}
}

const (
	bringAtOnce   = 25              // people read from the archive at a time
	personTimeout = 3 * time.Minute // one person's files checked, copied and saved
	lookAround    = 250 * time.Millisecond
	batchWait     = 3 * time.Second // looked at again while a batch of 200 runs
	scannerWait   = time.Minute     // and while the virus scanner is away
)

// How a slice ends, when nothing went wrong.
var (
	errSliceOver = errors.New("the slice is over: the run goes on in its job's next turn")
	errRunLeft   = errors.New("the run is paused, over, or another slice has it")
)

// bringSlice is one slice of a run, as p.
type bringSlice struct {
	s      *Service
	run    store.JobadderBringRun
	p, sys authz.Principal
	until  time.Time
	people int       // it may still do
	looked time.Time // when it last looked who waits
}

// runBringAll runs a slice.
func (s *Service) runBringAll(ctx context.Context, job jobqueue.Job) error {
	var payload api.JobadderBringAllJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	ctx, stop := jobqueue.KeepLease(ctx, s.pool, job)
	defer stop()
	sl := &bringSlice{s: s, sys: authz.System(job.TenantID), until: time.Now().Add(s.bringAll.Slice), people: s.bringAll.People}
	err := sl.begin(ctx, payload.RunId)
	if err == nil {
		err = sl.work(ctx)
	}
	switch {
	case errors.Is(err, errRunLeft):
		return nil
	case ctx.Err() != nil: // the worker stops, or lost the job: the next one goes on
		return jobqueue.Later(time.Now())
	case !errors.Is(err, errSliceOver):
		return err
	case job.Attempts > 1: // tried again after a fault and got on: the next turn starts with every try
		return database.InTx(ctx, s.pool, sl.sys, func(tx pgx.Tx) error { return queueBringAll(ctx, tx, job.TenantID, payload.RunId) })
	}
	return jobqueue.Later(time.Now())
}

// begin takes the run for this slice: its next number, who it runs as, how
// many are left and its pace.
func (sl *bringSlice) begin(ctx context.Context, runID string) error {
	paused, wait := "", false
	err := database.InTx(ctx, sl.s.pool, sl.sys, func(tx pgx.Tx) error {
		q := store.New(tx)
		run, err := q.LockJobadderBringRun(ctx, runID)
		if database.IsNoRows(err) || (err == nil && !going(run)) {
			return errRunLeft
		}
		if err != nil {
			return err
		}
		sl.run = run
		p, ok, err := sl.s.deps.Users.PrincipalFor(ctx, tx, run.RunsAs)
		if err != nil {
			return err
		}
		if !ok || mayBringAll(p) != "" {
			paused = "access"
			return nil
		}
		sl.p = p
		imports, err := q.JobadderImportNow(ctx)
		switch {
		case err != nil:
			return err
		case writing(imports):
			wait = true
			return nil
		case imports.Unfinished != "" && imports.Unfinished != run.ImportSeen: // stopped half way since whoever runs it looked
			paused = "import"
			return nil
		}
		now := paceOf(run).roll(done(run), time.Now())
		params := store.BeginJobadderBringSliceParams{ID: runID, PaceSince: now.Since, PaceFrom: int32(now.From)} //nolint:gosec // people, far below
		if now.Per != nil {
			per := int32(*now.Per) //nolint:gosec // people a minute
			params.PerMinute = &per
		}
		sl.run, err = q.BeginJobadderBringSlice(ctx, params)
		return err
	})
	switch {
	case err != nil:
		return err
	case paused != "":
		return sl.pause(ctx, paused)
	case wait:
		return sl.forImport(ctx)
	}
	if err := sl.roomLeft(ctx); err != nil {
		return err
	}
	return sl.aside(ctx)
}

// forImport waits for an import that writes people, their notes and files.
func (sl *bringSlice) forImport(ctx context.Context) error {
	if _, err := sl.waitFor(ctx, "import"); err != nil {
		return err
	}
	return jobqueue.Later(time.Now().Add(importWait))
}

// work brings people in until the slice, the archive or the run is over.
func (sl *bringSlice) work(ctx context.Context) error {
	for {
		var next []store.NextJobadderToBringRow
		if err := sl.asSystem(ctx, func(_ pgx.Tx, q *store.Queries) (err error) {
			next, err = q.NextJobadderToBring(ctx, store.NextJobadderToBringParams{RunID: sl.run.ID, People: bringAtOnce})
			return err
		}); err != nil {
			return err
		}
		again := len(next) == 0
		if again { // no one left: those that failed, once more; else it is over
			var err error
			if next, err = sl.walked(ctx); err != nil {
				return err
			}
		}
		for _, n := range next {
			if err := sl.one(ctx, n, again); err != nil {
				return err
			}
			if err := sl.mayGoOn(ctx); err != nil {
				return err
			}
		}
	}
}

// mayGoOn ends the slice when its time is over, or others wait.
func (sl *bringSlice) mayGoOn(ctx context.Context) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if sl.people--; sl.people <= 0 || time.Now().After(sl.until) {
		return errSliceOver
	}
	if err := sl.roomLeft(ctx); err != nil {
		return err
	}
	if time.Since(sl.looked) < lookAround {
		return nil
	}
	sl.looked = time.Now()
	if wait, err := jobqueue.OthersWait(ctx, sl.s.pool, "core", jobqueue.RankImport, sl.s.bringAll.OthersFor); err != nil {
		return err
	} else if wait {
		return errSliceOver
	}
	return sl.aside(ctx)
}

// aside leaves the way to a colleague's batch of 200.
func (sl *bringSlice) aside(ctx context.Context) error {
	batch, err := jobqueue.UnderWay(ctx, sl.s.pool, sl.sys.TenantID, api.JobKindJobadderBringBatch)
	if err != nil || !batch {
		return err
	}
	if _, err := sl.waitFor(ctx, "batch"); err != nil {
		return err
	}
	return jobqueue.Later(time.Now().Add(batchWait))
}

func (sl *bringSlice) roomLeft(ctx context.Context) error {
	if free := sl.s.freeRoom(); free >= 0 && free < sl.s.bringAll.KeepFree {
		return sl.pause(ctx, "disk")
	}
	return nil
}

// one brings the next person in, or keeps why not. again: they failed
// before, and are tried once more.
func (sl *bringSlice) one(ctx context.Context, n store.NextJobadderToBringRow, again bool) error {
	left, err := sl.bring(ctx, n, again)
	for try := 1; try < 3 && err != nil && troubleOf(err) == troubleAgain && ctx.Err() == nil; try++ {
		time.Sleep(time.Duration(try) * 100 * time.Millisecond)
		left, err = sl.bring(ctx, n, again)
	}
	switch {
	case err == nil && left:
		return errRunLeft
	case err == nil:
		return nil
	case errors.Is(err, errRunLeft):
		return err
	}
	switch troubleOf(err) {
	case troubleImport:
		return sl.forImport(ctx)
	case troubleScanner:
		since, werr := sl.waitFor(ctx, "scanner")
		if werr != nil {
			return werr
		}
		if time.Since(since) >= sl.s.bringAll.GiveUp {
			return sl.pause(ctx, "scanner")
		}
		return jobqueue.Later(time.Now().Add(scannerWait))
	case troubleDisk:
		return sl.pause(ctx, "disk")
	case troubleDatabase:
		return sl.pause(ctx, "database")
	case troubleConnection:
		return err
	case troubleGone:
		return sl.passed(ctx, n, again, nil)
	default:
	}
	r := refusalOf(err)
	if r.Failed {
		logx.From(ctx).Warn("an archive person was not brought in", "person_id", n.ID, "run_id", sl.run.ID, "again", again, "error", err)
	}
	return sl.passed(ctx, n, again, &r)
}

// bring brings one person in and counts them, in one transaction; left:
// the run was paused or stopped meanwhile.
func (sl *bringSlice) bring(ctx context.Context, n store.NextJobadderToBringRow, again bool) (left bool, err error) {
	defer func() {
		if r := recover(); r != nil { // about this person: the others go on
			err = fmt.Errorf("panic: %v", r)
		}
	}()
	// A worker told to stop finishes this one first (it takes a moment).
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), personTimeout)
	defer cancel()
	_, err = sl.s.bring(ctx, sl.p, n.ID, bringing{quiet: true, done: func(tx pgx.Tx, out Outcome) error {
		made, joined, toReview := 1, out.AlsoBrought, 0
		if out.Joined {
			made, joined = 0, 1+out.AlsoBrought
		}
		if out.Flagged {
			toReview = 1
		}
		return database.AsSystem(ctx, tx, sl.sys.TenantID, func() error {
			q := store.New(tx)
			unrefused, err := q.UnrefuseJobadderBring(ctx, store.UnrefuseJobadderBringParams{RunID: sl.run.ID, CandidateID: out.CandidateID})
			if err != nil {
				return err
			}
			//nolint:gosec // one person's records and files
			at, err := q.CountJobadderBringMade(ctx, store.CountJobadderBringMadeParams{ID: sl.run.ID, Slice: sl.run.Slice, Made: int32(made),
				Joined: int32(joined), Files: int32(out.FilesAdded), ResumesLeft: int32(out.ResumesLeft), ToReview: int32(toReview),
				Unrefused: int32(unrefused), Again: again, WalkAt: n.LastActiveAt, WalkID: n.ID})
			if database.IsNoRows(err) {
				return errRunLeft
			}
			left = at.Status != "running"
			return err
		})
	}})
	return left, err
}

// passed counts someone not brought in: r says why (nil: they are not in
// the archive any more).
func (sl *bringSlice) passed(ctx context.Context, n store.NextJobadderToBringRow, again bool, r *refusal) error {
	inRow := 0
	err := sl.asSystem(ctx, func(_ pgx.Tx, q *store.Queries) error {
		if r == nil { // there after all: kept as refused, or the run would never end
			there, err := q.JobadderPeopleKeys(ctx, []string{n.ID})
			if err != nil {
				return err
			}
			if len(there) == 1 && there[0].CandidateID == nil {
				r = &refusal{Code: string(api.ErrorCodeNOTFOUND), Message: "HyPlug could not open their record. Try Bring into HyPlug on their page in the archive."}
			}
		}
		more, err := sl.keepRefusal(ctx, q, n.ID, again, r)
		if err != nil {
			return err
		}
		at, err := q.CountJobadderBringPassed(ctx, store.CountJobadderBringPassedParams{ID: sl.run.ID, Slice: sl.run.Slice, Refused: int32(more), //nolint:gosec // -1, 0 or 1
			Again: again, Failed: r != nil && r.Failed, WalkAt: n.LastActiveAt, WalkID: n.ID})
		if database.IsNoRows(err) || (err == nil && at.Status != "running") {
			if err == nil {
				inRow = -1 // counted, and the run left after it
				return nil
			}
			return errRunLeft
		}
		inRow = int(at.FailedInRow)
		return err
	})
	switch {
	case err != nil:
		return err
	case inRow < 0:
		return errRunLeft
	case inRow >= failuresInRow && !again:
		return sl.pause(ctx, "failures")
	}
	return nil
}

// keepRefusal writes, changes or removes (r nil) someone's row, and says how
// many rows more there are.
func (sl *bringSlice) keepRefusal(ctx context.Context, q *store.Queries, personID string, again bool, r *refusal) (int, error) {
	switch {
	case r == nil && again:
		n, err := q.DeleteJobadderBringRefused(ctx, store.DeleteJobadderBringRefusedParams{RunID: sl.run.ID, PersonID: personID})
		return -int(n), err
	case r == nil:
		return 0, nil
	case again:
		return 0, q.RetriedJobadderBringRefused(ctx, store.RetriedJobadderBringRefusedParams{RunID: sl.run.ID, PersonID: personID,
			Code: r.Code, Message: r.Message, CandidateID: r.CandidateID, Failed: r.Failed})
	}
	n, err := q.InsertJobadderBringRefused(ctx, store.InsertJobadderBringRefusedParams{RunID: sl.run.ID, PersonID: personID,
		Code: r.Code, Message: r.Message, CandidateID: r.CandidateID, Failed: r.Failed})
	return int(n), err
}

// walked is what follows a walk that found no one: those that failed (each
// tried once more), another walk when anyone was done since this one began
// (someone may have been added, or changed, behind it), else the run is done.
func (sl *bringSlice) walked(ctx context.Context) ([]store.NextJobadderToBringRow, error) {
	var again []store.NextJobadderToBringRow
	over := false
	err := sl.asSystem(ctx, func(tx pgx.Tx, q *store.Queries) error {
		run, err := q.LockJobadderBringRun(ctx, sl.run.ID)
		if database.IsNoRows(err) || (err == nil && (run.Slice != sl.run.Slice || run.Status != "running")) {
			return errRunLeft
		}
		if err != nil {
			return err
		}
		failed, err := q.JobadderBringToRetry(ctx, store.JobadderBringToRetryParams{RunID: run.ID, People: bringAtOnce})
		if err != nil {
			return err
		}
		for _, id := range failed {
			again = append(again, store.NextJobadderToBringRow{ID: id})
		}
		if len(again) > 0 {
			return nil
		}
		if done(run) != int(run.WalkFrom) {
			return q.RestartJobadderBringWalk(ctx, store.RestartJobadderBringWalkParams{ID: run.ID, Slice: run.Slice})
		}
		over = true
		run, err = q.EndJobadderBringRun(ctx, store.EndJobadderBringRunParams{ID: run.ID, Status: "done"})
		if err != nil {
			return err
		}
		return sl.s.audit(ctx, tx, "jobadder.bring_all_finished", "jobadder_bring_run", run.ID, soFar(run, map[string]any{"filesAdded": run.FilesAdded}))
	})
	if err == nil && over {
		err = errRunLeft
	}
	return again, err
}

// pause pauses the run by itself, saying why.
func (sl *bringSlice) pause(ctx context.Context, why string) error {
	if err := sl.asSystem(ctx, func(tx pgx.Tx, _ *store.Queries) error {
		return sl.s.pauseByItself(ctx, tx, sl.run.ID, why)
	}); err != nil {
		return err
	}
	return errRunLeft
}

func (s *Service) pauseByItself(ctx context.Context, tx pgx.Tx, runID, why string) error {
	q := store.New(tx)
	n, err := q.PauseJobadderBringRun(ctx, store.PauseJobadderBringRunParams{ID: runID, Why: why})
	if err != nil || n == 0 { // paused or stopped by someone meanwhile
		return err
	}
	run, err := q.GetJobadderBringRun(ctx, runID)
	if err != nil {
		return err
	}
	return s.audit(ctx, tx, "jobadder.bring_all_paused", "jobadder_bring_run", runID, soFar(run, map[string]any{"why": why}))
}

// waitFor notes what a running run waits for, and since when.
func (sl *bringSlice) waitFor(ctx context.Context, what string) (time.Time, error) {
	since := time.Now()
	err := sl.asSystem(ctx, func(_ pgx.Tx, q *store.Queries) error {
		if err := q.WaitJobadderBringRun(ctx, store.WaitJobadderBringRunParams{ID: sl.run.ID, WaitingFor: what}); err != nil {
			return err
		}
		run, err := q.GetJobadderBringRun(ctx, sl.run.ID)
		if err == nil && run.WaitingSince != nil {
			since = *run.WaitingSince
		}
		return err
	})
	return since, err
}

func (sl *bringSlice) asSystem(ctx context.Context, fn func(tx pgx.Tx, q *store.Queries) error) error {
	return database.InTx(ctx, sl.s.pool, sl.sys, func(tx pgx.Tx) error { return fn(tx, store.New(tx)) })
}

// bringAllDied pauses a run whose job stopped on every try, unless another
// job has it.
func (s *Service) bringAllDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.JobadderBringAllJob
	if err := job.Decode(&payload); err != nil {
		return nil //nolint:nilerr // an unreadable job names no run
	}
	other, err := jobqueue.ActiveBesides(ctx, tx, []api.JobKind{api.JobKindJobadderBringAll}, "runId", payload.RunId, job.ID)
	if err != nil || other {
		return err
	}
	return s.pauseByItself(ctx, tx, payload.RunId, "died")
}
