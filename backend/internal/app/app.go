// Package app starts HyPlug: it reads the configuration, connects to the
// database, wires the modules, and runs either the HTTP API or the worker.
package app

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/integrations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/buildinfo"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/heartbeat"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/httpserver"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/mail"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/mailcheck"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/virusscan"
)

// maxJSONBodyBytes limits JSON request bodies (uploads have their own limit).
const maxJSONBodyBytes = 1 << 20

// Deps are the shared building blocks every module is made from.
type Deps struct {
	Config   config.Config
	Logger   *slog.Logger
	Pool     *pgxpool.Pool
	Verifier *authn.Verifier
	Files    *blob.Store
	// MailServers looks up where email domains receive mail (contacts' email
	// check). Tests replace it with a fake that needs no network.
	MailServers contacts.MailServers
	// Mailboxes asks mail servers whether a mailbox exists (contacts' email
	// verifier, port 25). Tests replace it with a fake that needs no network.
	Mailboxes contacts.Mailboxes
	// Mail sends email from the app (the configured SMTP server).
	Mail mail.Sender
}

// newMailSender returns the sender for the configured mail server, or one that
// fails every email with the reason when none is set up.
func newMailSender(c config.SMTP) mail.Sender {
	if c.Addr == "" {
		return mail.Unconfigured{}
	}
	return mail.NewSMTP(mail.Config{Addr: c.Addr, Username: c.Username, Password: c.Password, From: c.From, TLS: c.TLS})
}

// minConnections is how many database connections the API and the Go worker
// may each open at least. pgx's own number is one per processor (4 at least):
// on a server of 8, the worker's five slots (each may hold two), its listener
// and its upkeep had 8 between them, and what someone waited for waited for a
// connection. PostgreSQL gives these roles 97 of its 100: 32 to these two; 23
// to the AI worker (two for each of its 8 slots, 4, and 3 for its lane of what
// people wait for), 47 with as many speech readers as a server can ask for
// (HP_AI_DICTATION_READERS=8: a slot each, and as many for Whisper); one of
// its own to each Outlook send or sync (5 slots); 3 to the backup or a
// command: 87 at most. Where recorded calls are read in a container of their
// own (HP_AI_SPEECH=apart) the AI worker has only Whisper's slots, 31 at
// most, and the reader one for each of its children, 9 at most, twice that
// while an update has two of them: 89.
const minConnections = 16

// databaseWait is how long the API and the worker wait for a database that is
// not up yet as they start: when the server itself starts again everything
// starts at once, and a database stopped hard puts its files right first.
// Giving up at once had Docker start them again and again, up to a minute
// apart and each time perhaps at another address.
const databaseWait = 5 * time.Minute

// NewDeps connects to the database (one that is not up yet is waited for,
// databaseWait at most) and refuses to continue if it is unsafe or
// out of date: connected as a role that bypasses tenant isolation, or behind
// the code's migrations.
func NewDeps(ctx context.Context, cfg config.Config, logger *slog.Logger) (Deps, func(), error) {
	pool, err := database.ConnectWhenUp(ctx, cfg.DatabaseURL, minConnections, databaseWait, func(why error) {
		logger.Warn("waiting for the database", "error", why)
	})
	if err != nil {
		return Deps{}, nil, err
	}
	fail := func(err error) (Deps, func(), error) {
		pool.Close()
		return Deps{}, nil, err
	}
	if err := database.CheckRestrictedRole(ctx, pool); err != nil {
		return fail(err)
	}
	pending, err := database.PendingMigrations(ctx, cfg.DatabaseURL, db.Migrations())
	if err != nil {
		return fail(err)
	}
	if pending > 0 {
		return fail(fmt.Errorf("the database is %d migration(s) behind this code; run `hp migrate` first", pending))
	}
	files, err := blob.New(cfg.FilesDir, cfg.FilesURLSecret, cfg.InternalBaseURL)
	if err != nil {
		return fail(err)
	}
	if cfg.ClamAVAddr != "" { // every file checked for viruses before it is kept
		files.ScanWith(virusscan.Scanner{Addr: cfg.ClamAVAddr}.Scan)
	}
	// A file link works only while the AI job carrying it runs.
	files.RequireLiveJob(func(ctx context.Context, key, sig string) (bool, error) {
		return jobqueue.FileLinkLive(ctx, pool, key, sig)
	})
	return Deps{
		Config:   cfg,
		Logger:   logger,
		Pool:     pool,
		Verifier: authn.NewVerifier(cfg.AuthJWTSecret, cfg.AuthIssuer, cfg.AuthAudience),
		Files:    files,

		MailServers: net.DefaultResolver,
		Mailboxes:   mailcheck.New(),
		Mail:        newMailSender(cfg.SMTP),
	}, pool.Close, nil
}

// NewHTTPHandler builds the complete HTTP API.
func NewHTTPHandler(d Deps, m *Modules) (http.Handler, error) {
	return httpserver.New(httpserver.Options{
		Logger:         d.Logger,
		API:            m.Server(),
		Authenticate:   m.authenticate,
		Files:          d.Files,
		Office:         m.Cvformats.OfficeHandler(),
		Ready:          func(ctx context.Context) error { return d.Pool.Ping(ctx) },
		MaxBodyBytes:   maxJSONBodyBytes,
		MaxUploadBytes: d.Config.MaxUploadBytes,
		ClientIPHeader: d.Config.ClientIPHeader,
		// Server errors of signed-in requests go to Settings › System › Problems.
		OnServerError: func(ctx context.Context, e httpserver.ServerError) {
			m.Problems.RecordServerError(ctx, e.Principal, e.Method, e.Route, e.Path, e.RequestID, e.Err)
		},
	})
}

// relinkTTL is how long a renewed file link for an AI-queue job lasts: as
// long as the first (the AI worker may be busy or down for a while).
const relinkTTL = 7 * 24 * time.Hour

// NewWorker builds the Go worker for the core job queue.
func NewWorker(d Deps, m *Modules) (*jobqueue.Worker, error) {
	handlers, err := m.JobHandlers()
	if err != nil {
		return nil, err
	}
	host, _ := os.Hostname()
	return &jobqueue.Worker{
		Pool:     d.Pool,
		Queue:    jobqueue.QueueCore,
		ID:       fmt.Sprintf("go:%s:%d", host, os.Getpid()),
		Handlers: handlers,
		Outside:  m.OutsideJobHandlers(),
		OnDead:   m.DeadJobHandlers(),
		Relink:   func(link string) (string, bool) { return d.Files.Renew(link, relinkTTL) },
		Logger:   d.Logger,
		Lease:    5 * time.Minute,
		Idle:     2 * time.Second,
		// Tests run the worker step by step (RunOnce); Run uses this.
		Concurrency: d.Config.WorkerConcurrency,
		Urgent:      1,
	}, nil
}

// RunAPI serves HTTP until ctx is cancelled, then shuts down gracefully.
func RunAPI(ctx context.Context, getenv func(string) string, out io.Writer) error {
	cfg, err := config.Load(getenv)
	if err != nil {
		return err
	}
	logger := logx.New(out, "api", cfg.LogFormat, cfg.LogLevel)
	d, closeDeps, err := NewDeps(ctx, cfg, logger)
	if err != nil {
		return err
	}
	defer closeDeps()
	handler, err := NewHTTPHandler(d, NewModules(d))
	if err != nil {
		return err
	}
	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       2 * time.Minute,
		WriteTimeout:      2 * time.Minute,
		IdleTimeout:       2 * time.Minute,
	}
	serveErr := make(chan error, 1)
	go func() {
		logger.Info("api listening", "addr", cfg.HTTPAddr, "env", cfg.Env)
		serveErr <- srv.ListenAndServe()
	}()
	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
		logger.Info("api shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cfg.ShutdownTimeout)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
}

// RunWorker processes core-queue jobs until ctx is cancelled.
func RunWorker(ctx context.Context, getenv func(string) string, out io.Writer) error {
	cfg, err := config.Load(getenv)
	if err != nil {
		return err
	}
	logger := logx.New(out, "worker", cfg.LogFormat, cfg.LogLevel)
	d, closeDeps, err := NewDeps(ctx, cfg, logger)
	if err != nil {
		return err
	}
	defer closeDeps()
	m := NewModules(d)
	w, err := NewWorker(d, m)
	if err != nil {
		return err
	}
	go upkeep(ctx, d, m)
	// Says every half minute that it runs, and which version (Settings › System).
	go heartbeat.Run(ctx, d.Pool, heartbeat.Worker, buildinfo.Version(), logger)
	// Tells HP_ALERT_EMAIL when the server needs someone (failed backups, a full
	// disk, a LinkedIn companion read that keeps failing, calls read slower
	// than people speak...).
	go (&alerts.Watcher{Checks: alerts.Checks{DB: d.Pool, FilesDir: cfg.FilesDir, Version: buildinfo.Version(),
		More: []func(context.Context) ([]alerts.Problem, error){m.Companion.AlertProblems, m.Companion.HealProblems, m.Dictations.AlertProblems}}, Mail: d.Mail, To: cfg.AlertEmails,
		Server: cfg.PublicURL, Log: logger.With("part", "alerts")}).Run(ctx)
	return w.Run(ctx)
}

// upkeep, when the worker starts and every hour after (several workers
// doing it at once is harmless): deletes finished and dead jobs after
// jobqueue.KeepFinished, and problems people hit not seen for 30 days, ends the reading of documents left "being read"
// with no job to finish it (a crash, a restore), deletes for good the
// duplicates merged more than 30 days ago (no longer undone), queues the CV
// reader's weekly training when due, queues the exchange rates' fetch and
// the weekly gather of calls with an outcome when none is waiting (none done
// yet, or one given up), queues each company's check of its open and
// on-hold jobs for new possible candidates (Bola's alerts) when none is
// waiting, looks after the fixes of LinkedIn's pages, has the previews of
// formatted CVs made again where they may leave part of the CV out, and
// forgets dictations and call outcome suggestions over an hour old.
func upkeep(ctx context.Context, d Deps, m *Modules) {
	for {
		upkeepOnce(ctx, d, m)
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Hour):
		}
	}
}

// upkeepOnce is one round of the upkeep.
func upkeepOnce(ctx context.Context, d Deps, m *Modules) {
	if n, err := jobqueue.Prune(ctx, d.Pool, jobqueue.KeepFinished); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("old jobs not pruned", "error", err)
		}
	} else if n > 0 {
		d.Logger.Info("old jobs pruned", "count", n)
	}
	if n, err := m.Problems.Prune(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("old problems not pruned", "error", err)
		}
	} else if n > 0 {
		d.Logger.Info("old problems pruned", "count", n)
	}
	if n, err := m.Documents.ReconcileReading(ctx, 500); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("documents left being read not checked", "error", err)
		}
	} else if n > 0 {
		d.Logger.Info("documents left being read set right", "count", n)
	}
	// How the LinkedIn companion's reads went: days over 30 forgotten at every company.
	if n, err := m.Companion.ForgetOldReads(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("old companion read counts not forgotten", "error", err)
		}
	} else if n > 0 {
		d.Logger.Info("old companion read counts forgotten", "count", n)
	}
	// A LinkedIn read that keeps failing gets a fix, one being tried is kept or taken back (1.255.0).
	if n, err := m.Companion.HealSweep(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("LinkedIn fixes not all looked after", "error", err, "companies", n)
		}
	} else if n > 0 {
		d.Logger.Info("LinkedIn fixes looked after", "companies", n)
	}
	// Merged duplicates whose 30 days to undo the merge are over go for good (1.192.0).
	if n, err := m.Candidates.PurgeExpiredMerges(ctx, 500); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("merged duplicates not all purged", "error", err, "purged", n)
		}
	} else if n > 0 {
		d.Logger.Info("merged duplicates purged", "count", n)
	}
	// The CV reader learns from corrections: once a week, once the server has enough of them.
	if q, err := QueueCVLearning(ctx, d.Pool, CVLearnOptions{By: documents.LearnWeekly}); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("the CV reader's weekly training not queued", "error", err)
		}
	} else if q.Run != "" {
		d.Logger.Info("the CV reader's weekly training queued", "cvs", q.CVs, "corrections", q.Corrections, "batches", q.Batches)
	}
	// The day's exchange rates to the ringgit: one fetch waiting for the whole server.
	if queued, err := m.Rates.Schedule(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("exchange rates fetch not queued", "error", err)
		}
	} else if queued {
		d.Logger.Info("exchange rates fetch queued")
	}
	// The outcome model learns from the calls saved with an outcome once a week: one gather waiting for the whole server.
	if queued, err := m.Notes.ScheduleOutcomeGather(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("call outcomes gather not queued", "error", err)
		}
	} else if queued {
		d.Logger.Info("call outcomes gather queued")
	}
	// Bola's alerts: each company's open and on-hold jobs checked for new possible candidates (1.218.0).
	if n, err := watchForMatches(ctx, m); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("checks for new possible candidates not all queued", "error", err, "queued", n)
		}
	} else if n > 0 {
		d.Logger.Info("checks for new possible candidates queued", "companies", n)
	}
	// The candidates of each company's fresh leads are found by themselves, so someone is told of those worth pitching (1.283.0).
	if n, err := findForFreshLeads(ctx, m); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("candidates for fresh leads not all being found", "error", err, "leads", n)
		}
	} else if n > 0 {
		d.Logger.Info("candidates for fresh leads being found", "leads", n)
	}
	// A Bring in all under way that lost its job goes on (1.262.0).
	if n, err := keepBringAllGoing(ctx, d, m); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("Bring in all runs not all seen to", "error", err, "queued", n)
		}
	} else if n > 0 {
		d.Logger.Info("Bring in all runs queued again", "companies", n)
	}
	// Previews of formatted CVs that may leave part of the CV out.
	if n, err := remakePDFs(ctx, d.Pool, m); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("previews of formatted CVs not all made again", "error", err, "queued", n)
		}
	} else if n > 0 {
		d.Logger.Info("previews of formatted CVs being made again", "count", n)
	}
	// Dictations (and recordings of call parts kept to read again) are kept an hour, also where no one dictates since.
	if n, err := m.Dictations.ForgetOld(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("old dictations not all forgotten", "error", err, "forgotten", n)
		}
	} else if n > 0 {
		d.Logger.Info("old dictations forgotten", "count", n)
	}
	// The Today list's Archive keeps what was finished for 30 days, also of someone who no longer opens HyPlug.
	if n, err := m.Today.ForgetOldDone(ctx); err != nil {
		if ctx.Err() == nil {
			d.Logger.Warn("old done items not deleted from the Today archive", "error", err)
		}
	} else if n > 0 {
		d.Logger.Info("done items over 30 days old deleted from the Today archive", "count", n)
	}
	// Outcome suggestions are kept an hour, also where no one asked for one since.
	if err := m.Notes.ForgetOldSuggestions(ctx); err != nil && ctx.Err() == nil {
		d.Logger.Warn("old call outcome suggestions not forgotten", "error", err)
	}
}

// authenticate signs a request in: with an API key (integrations), a Send
// to HyPlug code (jobadder), or a user's sign-in token (identity).
func (m *Modules) authenticate(ctx context.Context, token string) (authz.Principal, error) {
	if integrations.IsAPIKey(token) {
		return m.Integrations.Authenticate(ctx, token)
	}
	if jobadder.IsTransferCode(token) {
		return m.Jobadder.AuthenticateTransferCode(ctx, token)
	}
	return m.Identity.Authenticate(ctx, token)
}
