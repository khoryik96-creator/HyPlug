package jobadder

// Bring in all (1.262.0): everyone left in the archive brought into HyPlug
// by one press of an owner or admin, in the background. A run (one at a time
// a company) walks the archive, the most recently active first, and brings
// each person in exactly as Bring into HyPlug brings one, in a transaction
// of their own, as whoever started it or last pressed Go on. It keeps no
// list of people: where it got to, its counters, and a row for each one not
// brought in, with why. The run's job is bring_all_job.go; what it would do
// is said before it starts (bring_all_plan.go).

import (
	"cmp"
	"context"
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const bringRunOneIndex = "jobadder_bring_run_one_idx"

// BringAllRun is a run as its page shows it.
type BringAllRun struct {
	store.JobadderBringRun
	Left                   int
	CVsWaiting             int
	PerMinute, MinutesLeft *int
	// Who started it, who the rest are brought in as, who paused it ("" itself) and who stopped it.
	StartedName, RunsAsName, PausedName, EndedName string
	PausedMessage                                  *string
	Owned                                          []Owned // the new candidates, by whose they are, the most first
}

// Owned is how many of the new candidates are someone's.
type Owned struct {
	ID, Name string
	Made     int
}

func done(r store.JobadderBringRun) int { return int(r.Made + r.Joined + r.Refused) }

func going(r store.JobadderBringRun) bool { return r.Status == "queued" || r.Status == "running" }

func paceOf(r store.JobadderBringRun) pace {
	p := pace{Since: r.PaceSince, From: int(r.PaceFrom)}
	if r.PerMinute != nil {
		n := int(*r.PerMinute)
		p.Per = &n
	}
	return p
}

// mayBringAll says why p may not run Bring in all ("" when they may): a
// person of the company (what they make is theirs) who may bring people in
// and sees every candidate, as the archive is seen.
func mayBringAll(p authz.Principal) string {
	switch {
	case !strings.HasPrefix(p.UserID, "usr_"):
		return "Only a person can bring everyone in: the candidates made are theirs."
	case !p.Can(api.PermissionJobadderBringAllManage) || !p.Can(api.PermissionCandidatesCreate):
		return "Your role may not add candidates, so you cannot bring everyone in."
	case p.Scope().Users != nil:
		return "Your role sees only some candidates, so you cannot bring everyone in."
	}
	return ""
}

func allowed(p authz.Principal) error {
	if why := mayBringAll(p); why != "" {
		return apperr.New(api.ErrorCodeFORBIDDEN, why)
	}
	return nil
}

// StartBringAll queues a run over everyone left in the archive.
func (s *Service) StartBringAll(ctx context.Context, p authz.Principal) (BringAllRun, error) {
	if err := allowed(p); err != nil {
		return BringAllRun{}, err
	}
	var out BringAllRun
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		last, err := q.LastJobadderBringRun(ctx)
		if err != nil && !database.IsNoRows(err) {
			return err
		}
		if err == nil && (going(last) || last.Status == "paused") {
			return bringAllBusy(last.ID)
		}
		seen, err := besideNoImport(ctx, q)
		if err != nil {
			return err
		}
		left, err := q.CountJobadderToBring(ctx)
		if err != nil {
			return err
		}
		if left == 0 {
			return apperr.New(api.ErrorCodeJOBADDERNOTHINGTOBRING, "No one to bring in: everyone in the archive is in HyPlug already.")
		}
		if err := s.checkRoom(ctx, q, int(left)); err != nil {
			return err
		}
		run, err := q.InsertJobadderBringRun(ctx, store.InsertJobadderBringRunParams{UserID: p.UserID, People: left, PerMinute: last.PerMinute,
			ImportSeen: seen})
		if err != nil {
			return err
		}
		if err := queueBringAll(ctx, tx, p.TenantID, run.ID); err != nil {
			return err
		}
		if err := s.audit(ctx, tx, "jobadder.bring_all_started", "jobadder_bring_run", run.ID, map[string]any{"people": left}); err != nil {
			return err
		}
		out, err = s.bringAllView(ctx, tx, run)
		return err
	})
	if database.IsUniqueViolation(err, bringRunOneIndex) { // two presses at once
		return BringAllRun{}, bringAllBusy("")
	}
	return out, err
}

func bringAllBusy(runID string) error {
	e := apperr.New(api.ErrorCodeJOBADDERBRINGALLBUSY, "Everyone is being brought in already. Reload the page to see how far it is.")
	if runID != "" {
		e = e.WithDetail("runId", runID)
	}
	return e
}

func queueBringAll(ctx context.Context, tx pgx.Tx, tenantID, runID string) error {
	_, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindJobadderBringAll, api.JobadderBringAllJob{RunId: runID})
	return err
}

// BringAll is the run under way, else the last one (nil: never run).
func (s *Service) BringAll(ctx context.Context, p authz.Principal) (*BringAllRun, error) {
	var out *BringAllRun
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		run, err := store.New(tx).LastJobadderBringRun(ctx)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := seeToBringAll(ctx, tx, p.TenantID, run); err != nil {
			return err
		}
		view, err := s.bringAllView(ctx, tx, run)
		out = &view
		return err
	})
	return out, err
}

// seeToBringAll queues the job of a run waiting or running that has none
// (which only a fault leaves): it never stays "running" with nothing doing it.
func seeToBringAll(ctx context.Context, tx pgx.Tx, tenantID string, run store.JobadderBringRun) (bool, error) {
	if !going(run) {
		return false, nil
	}
	active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindJobadderBringAll}, "runId", run.ID)
	if err != nil || active {
		return false, err
	}
	return true, queueBringAll(ctx, tx, tenantID, run.ID)
}

// KeepBringAllGoing queues a company's run again when its job is gone (the
// worker's hourly upkeep); true when it did.
func (m *Module) KeepBringAllGoing(ctx context.Context, tenantID string) (bool, error) {
	queued := false
	err := database.InTx(ctx, m.service.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		run, err := store.New(tx).LastJobadderBringRun(ctx)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		queued, err = seeToBringAll(ctx, tx, tenantID, run)
		return err
	})
	return queued, err
}

// PauseBringAll pauses a run (whoever started it): the person being done is
// finished first.
func (s *Service) PauseBringAll(ctx context.Context, p authz.Principal, id string) (BringAllRun, error) {
	return s.changeBringAll(ctx, p, id, func(tx pgx.Tx, q *store.Queries, run store.JobadderBringRun) (store.JobadderBringRun, error) {
		if !going(run) {
			return run, ended(run)
		}
		if _, err := q.PauseJobadderBringRun(ctx, store.PauseJobadderBringRunParams{ID: id, Why: "person", PausedBy: &p.UserID}); err != nil {
			return run, err
		}
		if err := s.audit(ctx, tx, "jobadder.bring_all_paused", "jobadder_bring_run", id, soFar(run, map[string]any{"why": "person"})); err != nil {
			return run, err
		}
		return q.GetJobadderBringRun(ctx, id)
	})
}

// ResumeBringAll goes on with a paused run, as p from here on.
func (s *Service) ResumeBringAll(ctx context.Context, p authz.Principal, id string) (BringAllRun, error) {
	if err := allowed(p); err != nil {
		return BringAllRun{}, err
	}
	return s.changeBringAll(ctx, p, id, func(tx pgx.Tx, q *store.Queries, run store.JobadderBringRun) (store.JobadderBringRun, error) {
		if run.Status != "paused" {
			return run, ended(run)
		}
		seen, err := besideNoImport(ctx, q)
		if err != nil {
			return run, err
		}
		left, err := q.CountJobadderToBring(ctx)
		if err != nil {
			return run, err
		}
		if err := s.checkRoom(ctx, q, int(left)); err != nil {
			return run, err
		}
		was := run.RunsAs
		if run, err = q.ResumeJobadderBringRun(ctx, store.ResumeJobadderBringRunParams{ID: id, RunsAs: p.UserID, ImportSeen: seen}); err != nil {
			return run, err
		}
		if err := queueBringAll(ctx, tx, p.TenantID, id); err != nil {
			return run, err
		}
		return run, s.audit(ctx, tx, "jobadder.bring_all_resumed", "jobadder_bring_run", id, soFar(run, map[string]any{"sameUser": was == p.UserID}))
	})
}

// StopBringAll ends a run for good: those brought in stay, the rest stay in
// the archive.
func (s *Service) StopBringAll(ctx context.Context, p authz.Principal, id string) (BringAllRun, error) {
	return s.changeBringAll(ctx, p, id, func(tx pgx.Tx, q *store.Queries, run store.JobadderBringRun) (store.JobadderBringRun, error) {
		if run.Status == "stopped" {
			return run, nil
		}
		if err := ended(run); err != nil {
			return run, err
		}
		stopped, err := q.EndJobadderBringRun(ctx, store.EndJobadderBringRunParams{ID: id, Status: "stopped", EndedBy: &p.UserID})
		if err != nil {
			return run, err
		}
		return stopped, s.audit(ctx, tx, "jobadder.bring_all_stopped", "jobadder_bring_run", id, soFar(stopped, nil))
	})
}

// ended refuses to change a run that is over (nil for one that is not).
func ended(run store.JobadderBringRun) error {
	if run.Status == "done" || run.Status == "stopped" {
		return apperr.New(api.ErrorCodeJOBADDERBRINGALLENDED, "This run has ended. Reload the page to see how it went.")
	}
	return nil
}

// soFar adds a run's counters to what an audit entry says (numbers only).
func soFar(run store.JobadderBringRun, changes map[string]any) map[string]any {
	if changes == nil {
		changes = map[string]any{}
	}
	changes["made"], changes["joined"], changes["refused"] = run.Made, run.Joined, run.Refused
	return changes
}

func (s *Service) changeBringAll(ctx context.Context, p authz.Principal, id string,
	change func(tx pgx.Tx, q *store.Queries, run store.JobadderBringRun) (store.JobadderBringRun, error)) (BringAllRun, error) {
	var out BringAllRun
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		run, err := q.LockJobadderBringRun(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("run")
		}
		if err != nil {
			return err
		}
		if run, err = change(tx, q, run); err != nil {
			return err
		}
		out, err = s.bringAllView(ctx, tx, run)
		return err
	})
	return out, err
}

// bringAllView is a run with its names and how it goes.
func (s *Service) bringAllView(ctx context.Context, tx pgx.Tx, run store.JobadderBringRun) (BringAllRun, error) {
	v := BringAllRun{JobadderBringRun: run, Left: max(0, int(run.Total)-done(run))}
	ids := []string{run.StartedBy, run.RunsAs}
	for _, id := range []*string{run.PausedBy, run.EndedBy} {
		if id != nil {
			ids = append(ids, *id)
		}
	}
	var owners map[string]int
	if err := json.Unmarshal(run.Owners, &owners); err != nil {
		return v, err
	}
	ids = slices.AppendSeq(ids, maps.Keys(owners))
	names, err := s.deps.Users.UserNames(ctx, tx, ids)
	if err != nil {
		return v, err
	}
	name := func(id *string) string {
		if id == nil {
			return ""
		}
		if n := names[*id]; n != "" {
			return n
		}
		return "Someone who has left"
	}
	v.StartedName, v.RunsAsName, v.PausedName, v.EndedName = name(&run.StartedBy), name(&run.RunsAs), name(run.PausedBy), name(run.EndedBy)
	for id, made := range owners {
		v.Owned = append(v.Owned, Owned{ID: id, Name: name(&id), Made: made})
	}
	slices.SortFunc(v.Owned, func(a, b Owned) int { return cmp.Or(b.Made-a.Made, strings.Compare(a.ID, b.ID)) })
	if v.CVsWaiting, err = s.deps.Documents.ImportedWaiting(ctx, tx); err != nil {
		return v, err
	}
	switch {
	case going(run):
		if v.PerMinute = paceOf(run).perMinute(done(run), time.Now()); v.PerMinute != nil {
			m := minutesFor(v.Left, *v.PerMinute)
			v.MinutesLeft = &m
		}
	case run.PausedWhy != nil:
		m := pausedMessage(*run.PausedWhy, v.PausedName, v.RunsAsName, s.bringAll.KeepFree)
		v.PausedMessage = &m
	}
	return v, nil
}

// NotBrought is someone a run did not bring in.
type NotBrought struct {
	store.JobadderBringRefused
	FullName string
}

// BringAllRefused is a page of who a run did not bring in (after: the last
// page's next), and the next one's.
func (s *Service) BringAllRefused(ctx context.Context, p authz.Principal, id, after string, limit int) ([]NotBrought, *string, error) {
	out := []NotBrought{}
	var next *string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.GetJobadderBringRun(ctx, id); database.IsNoRows(err) {
			return apperr.NotFound("run")
		} else if err != nil {
			return err
		}
		rows, err := q.ListJobadderBringRefused(ctx, store.ListJobadderBringRefusedParams{RunID: id, After: after, Lim: int32(limit + 1)}) //nolint:gosec // 1..200 per the contract
		if err != nil {
			return err
		}
		if len(rows) > limit {
			rows = rows[:limit]
			next = &rows[limit-1].ID
		}
		ids := make([]string, len(rows))
		for i, r := range rows {
			ids[i] = r.PersonID
		}
		names, err := s.peopleNamed(ctx, tx, ids)
		if err != nil {
			return err
		}
		for _, r := range rows {
			one := NotBrought{JobadderBringRefused: r, FullName: "A JobAdder record removed since"}
			if n, ok := names[r.PersonID]; ok {
				one.FullName = n.Name
				if n.CandidateID != nil { // brought in since, by hand
					one.CandidateID = n.CandidateID
				}
			}
			out = append(out, one)
		}
		return nil
	})
	return out, next, err
}

// BringAllNews is a run to tell a user about: it ended, or paused, without them.
type BringAllNews struct {
	ID, Status            string // done, stopped or paused
	Made, Joined, Refused int
	Why                   string // of one paused
	At                    time.Time
}

// BringAllNewsFor are the runs the user started, or went on with, that ended
// or paused since then without them doing it, in the caller's transaction
// (the bell).
func (m *Module) BringAllNewsFor(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]BringAllNews, error) {
	rows, err := store.New(tx).JobadderBringRunsToTell(ctx, store.JobadderBringRunsToTellParams{UserID: userID, Since: &since})
	if err != nil {
		return nil, err
	}
	out := make([]BringAllNews, len(rows))
	for i, r := range rows {
		out[i] = BringAllNews{ID: r.ID, Status: r.Status, Made: int(r.Made), Joined: int(r.Joined), Refused: int(r.Refused)}
		if r.EndedAt != nil {
			out[i].At = *r.EndedAt
		} else if r.PausedAt != nil {
			view, err := m.service.bringAllView(ctx, tx, r)
			if err != nil {
				return nil, err
			}
			out[i].At, out[i].Why = *r.PausedAt, *view.PausedMessage
		}
	}
	return out, nil
}
