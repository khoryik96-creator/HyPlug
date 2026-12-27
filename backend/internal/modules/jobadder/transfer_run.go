package jobadder

// Send to HyPlug's runs on the job queue (1.250.0): the import of an
// export sent, the contacts' sorting, or a release, each as hp
// jobadder-import, hp jobadder-contacts and hp jobadder-release run them,
// their progress kept on the run for Settings › JobAdder import, their
// claim kept however many hours they take.

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// runTransfer runs a queued run. A run stopped part-way (the worker shut
// down or lost the job) stays running and goes on in the job's next try:
// each of them is safe to run again. Any other failure ends it failed,
// with why.
func (s *Service) runTransfer(ctx context.Context, job jobqueue.Job) error {
	var payload api.JobadderTransferRunJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	sys := authz.System(job.TenantID)
	var run store.JobadderTransferRun
	err := database.InTx(ctx, s.pool, sys, func(tx pgx.Tx) error {
		q := store.New(tx)
		var err error
		run, err = q.GetJobadderTransferRun(ctx, payload.RunId)
		if database.IsNoRows(err) || (err == nil && (run.Status == "done" || run.Status == "failed")) {
			run.ID = ""
			return nil
		}
		if err != nil {
			return err
		}
		return q.StartJobadderTransferRun(ctx, run.ID)
	})
	if err != nil || run.ID == "" {
		return err
	}
	ctx, stop := jobqueue.KeepLease(ctx, s.pool, job)
	defer stop()
	progress := &runProgress{s: s, ctx: ctx, who: sys, run: run.ID}
	summary, keep, runErr := s.doRun(ctx, run, progress)
	if ctx.Err() != nil { // stopped, not failed: the job's next try goes on
		return context.Cause(ctx)
	}
	return s.finishRun(context.WithoutCancel(ctx), sys, run, summary, keep, runErr)
}

// doRun does a run's work: its summary (numbers only) and, for an import,
// the digests of the parts its manifest lists (other parts are superseded).
func (s *Service) doRun(ctx context.Context, run store.JobadderTransferRun, progress *runProgress) (map[string]any, []string, error) {
	switch run.Action {
	case "score_contacts":
		report, err := s.ScoreContacts(ctx, HealthOptions{Tenant: run.TenantID, Rules: DefaultHealthRules(time.Now()), Progress: progress})
		top := map[string]int{}
		for _, r := range report.Reasons {
			top[r.What] = r.Count
		}
		return map[string]any{"scored": report.Scored, "buckets": report.Buckets, "domains": report.Domains, "reasons": top}, nil, err
	case "release":
		var buckets []string
		if len(run.Buckets) > 0 {
			buckets = run.Buckets
		}
		opts := ReleaseOptions{Tenant: run.TenantID, Progress: progress, Buckets: buckets}
		if run.Chosen != nil {
			opts.ChosenRun = run.ID
		}
		out, err := s.Release(ctx, opts)
		summary := countsSummary(out.Counts)
		summary["held"] = map[string]int{"companies": out.Companies, "contacts": out.Contacts, "jobs": out.Jobs,
			"placements": out.Placements, "invoicesOnNoJob": out.InvoicesHeld}
		return summary, nil, err
	}
	keep, parts, hold, err := s.importFiles(ctx, run)
	if err != nil {
		return nil, nil, err
	}
	counts, err := s.Import(ctx, ImportOptions{Tenant: run.TenantID, ArchiveOnly: hold, Progress: progress,
		Manifest: transferFileName(s.deps.TransferDir, run.TenantID, "manifest", *run.Manifest, true), Parts: parts})
	return countsSummary(counts), keep, err
}

// importFiles are the digests and paths of an import's parts (those its
// manifest lists), and whether
// to hold what it brings: the first import is held in the archive until
// released, later ones only while it is.
func (s *Service) importFiles(ctx context.Context, run store.JobadderTransferRun) (keep, parts []string, hold bool, err error) {
	digests, err := manifestParts(transferFileName(s.deps.TransferDir, run.TenantID, "manifest", *run.Manifest, true))
	if err != nil {
		return nil, nil, false, err
	}
	err = database.InTx(ctx, s.pool, authz.System(run.TenantID), func(tx pgx.Tx) error {
		done, err := store.New(tx).JobadderImportFinished(ctx)
		hold = !done
		return err
	})
	for _, d := range digests {
		parts = append(parts, transferFileName(s.deps.TransferDir, run.TenantID, "part", d, true))
	}
	return digests, parts, hold, err
}

// finishRun ends a run done or failed, with what it did, and once an
// import is done drops the files it no longer needs (an older manifest,
// the last part of an older export, grown since).
func (s *Service) finishRun(ctx context.Context, sys authz.Principal, run store.JobadderTransferRun, summary map[string]any, keep []string, runErr error) error {
	if summary == nil {
		summary = map[string]any{}
	}
	raw, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	status, why := "done", (*string)(nil)
	if runErr != nil {
		msg := runError(runErr)
		status, why = "failed", &msg
	}
	var drop []string
	err = database.InTx(ctx, s.pool, sys, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := endTransferRun(ctx, q, store.FinishJobadderTransferRunParams{ID: run.ID, Status: status, Summary: raw, Error: why}); err != nil {
			return err
		}
		if status == "done" && run.Action == "import" {
			old, err := q.SupersededJobadderTransferFiles(ctx, store.SupersededJobadderTransferFilesParams{KeepParts: keep, KeepManifest: *run.Manifest, Before: run.CreatedAt})
			if err != nil {
				return err
			}
			for _, f := range old {
				if err := q.DeleteJobadderTransferFile(ctx, f.ID); err != nil {
					return err
				}
				drop = append(drop, transferFileName(s.deps.TransferDir, run.TenantID, f.Kind, f.Digest, true))
			}
		}
		return s.audit(ctx, tx, "jobadder.transfer_run_finished", "jobadder_transfer_run", run.ID,
			map[string]any{"action": run.Action, "status": status, "summary": summary, "filesDropped": len(drop)})
	})
	if err != nil {
		return err
	}
	for _, path := range drop {
		_ = os.Remove(path)
	}
	return nil
}

// transferDied ends a run whose job failed for good (on every try): failed, saying why.
func (s *Service) transferDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.JobadderTransferRunJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	q := store.New(tx)
	run, err := q.GetJobadderTransferRun(ctx, payload.RunId)
	if database.IsNoRows(err) || (err == nil && (run.Status == "done" || run.Status == "failed")) {
		return nil
	}
	if err != nil {
		return err
	}
	why := runError(errors.New("It stopped on every try: " + job.LastError))
	return endTransferRun(ctx, q, store.FinishJobadderTransferRunParams{ID: run.ID, Status: "failed", Summary: []byte("{}"), Error: &why})
}

// endTransferRun ends a run, and lets go of the records it was for.
func endTransferRun(ctx context.Context, q *store.Queries, end store.FinishJobadderTransferRunParams) error {
	if err := q.FinishJobadderTransferRun(ctx, end); err != nil {
		return err
	}
	return q.DropJobadderTransferRunRecords(ctx, end.ID)
}

// runProgress keeps a run's progress: the last line it said, at most every
// few seconds (a run says something for every few thousand records).
type runProgress struct {
	s    *Service
	ctx  context.Context
	who  authz.Principal
	run  string
	mu   sync.Mutex
	last time.Time
	line strings.Builder
}

// progressEvery is how often a run's progress is kept.
const progressEvery = 2 * time.Second

func (p *runProgress) Write(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.line.Write(b)
	said := p.line.String()
	if i := strings.LastIndexByte(strings.TrimRight(said, "\n"), '\n'); i >= 0 { // keep only the last line
		p.line.Reset()
		p.line.WriteString(said[i+1:])
	}
	if time.Since(p.last) < progressEvery || p.ctx.Err() != nil {
		return len(b), nil
	}
	line := progressLine(said)
	if line == "" {
		return len(b), nil
	}
	p.last = time.Now()
	_ = database.InTx(p.ctx, p.s.pool, p.who, func(tx pgx.Tx) error { // progress is shown only: a miss is not a failure
		return store.New(tx).SetJobadderTransferRunProgress(p.ctx, store.SetJobadderTransferRunProgressParams{ID: p.run, Progress: line})
	})
	return len(b), nil
}
