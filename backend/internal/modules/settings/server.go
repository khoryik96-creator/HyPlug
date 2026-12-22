package settings

// Settings › System's server checks, for the agency that runs the server:
// whether the workers run and on the API's version, whether the API can keep
// and open files, the files' disk, and what the alert emails report now.
// The page asks every few seconds: the checks that read the whole job table
// or write a file are kept for checksFor; the workers' reports (one small
// table) are read each time.

import (
	"context"
	"math"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/buildinfo"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/heartbeat"
)

// checksFor is how long the slow server checks are kept.
const checksFor = 30 * time.Second

// ServerSetup is what the server checks look at.
type ServerSetup struct {
	FilesDir string                     // HP_FILES_DIR: its disk's space
	Files    interface{ Check() error } // the uploaded files: written, read back and removed
	MailMode string                     // the server's own mail (HP_SMTP_*): live, test (a test inbox) or unconfigured
}

// mailProblem is what the server's own mail cannot do, in words ("" when it
// is set up). Every account email but an invitation goes from it only.
func mailProblem(mode string) string {
	const stopped = "password resets, links to connect Microsoft sign-in, \"Microsoft sign-in connected\" warnings, morning emails and alert emails"
	const invitations = "and invitations only arrive when the person inviting has connected their mailbox (Settings › Email connection); " +
		"an owner's or admin's invitation only from an Outlook mailbox."
	switch mode {
	case "live", "":
		return ""
	case "test":
		return "The server's own email (HP_SMTP_*) is a test inbox (Mailpit): " + stopped + " never reach anyone, " + invitations
	default:
		return "The server's own email (HP_SMTP_*) is not set up: " + stopped + " cannot be sent, " + invitations
	}
}

// UseServer gives Settings the server's files for its checks.
func (m *Module) UseServer(s ServerSetup) { m.service.server = s }

// Speech is how fast recorded calls are read into words (the dictations
// module's, passed in by internal/app), with the problem the alert emails
// report when they fall behind.
type Speech interface {
	Speed(ctx context.Context, db alerts.DB) (api.SpeechSpeed, []alerts.Problem, error)
}

// UseSpeech gives Settings the speed of speech reading for its checks.
func (m *Module) UseSpeech(s Speech) { m.service.speech = s }

// ServerChecks is how the server is.
type ServerChecks struct {
	Version     string
	Processes   []alerts.ProcessState
	Files       error // nil: files can be kept and opened
	Free, Total uint64
	SpaceKnown  bool
	Speech      *api.SpeechSpeed // nil: not known
	Problems    []alerts.Problem
}

// slowChecks are the checks kept for checksFor.
type slowChecks struct {
	problems    []alerts.Problem
	files       error
	free, total uint64
	spaceKnown  bool
	speech      *api.SpeechSpeed
}

// checksCache keeps the slow checks for a while (one per API process).
type checksCache struct {
	mu   sync.Mutex
	at   time.Time
	kept *slowChecks
	now  func() time.Time
}

// get returns the kept checks, or load's when they are older than checksFor.
// A failed load is not kept.
func (c *checksCache) get(load func() (*slowChecks, error)) (*slowChecks, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now
	if c.now != nil {
		now = c.now
	}
	if c.kept != nil && now().Sub(c.at) < checksFor {
		return c.kept, nil
	}
	got, err := load()
	if err != nil {
		return nil, err
	}
	c.kept, c.at = got, now()
	return got, nil
}

func (s *Service) serverChecks(ctx context.Context, tx pgx.Tx) (*ServerChecks, error) {
	checks := alerts.Checks{DB: tx, FilesDir: s.server.FilesDir, Version: buildinfo.Version()}
	out := ServerChecks{Version: checks.Version}
	var err error
	if out.Processes, err = checks.Processes(ctx); err != nil {
		return nil, err
	}
	slow, err := s.checks.get(func() (*slowChecks, error) {
		var sc slowChecks
		var err error
		if sc.problems, err = checks.OtherProblems(ctx); err != nil {
			return nil, err
		}
		if s.server.Files != nil {
			sc.files = s.server.Files.Check()
		}
		sc.free, sc.total, sc.spaceKnown = checks.Space()
		if s.speech != nil {
			speed, problems, err := s.speech.Speed(ctx, tx)
			if err != nil {
				return nil, err
			}
			sc.speech, sc.problems = &speed, append(sc.problems, problems...)
		}
		return &sc, nil
	})
	if err != nil {
		return nil, err
	}
	out.Problems = append(append(out.Problems, slow.problems...), alerts.ProcessProblems(out.Processes, out.Version)...)
	if text := mailProblem(s.server.MailMode); text != "" {
		out.Problems = append(out.Problems, alerts.Problem{Key: "server_mail", Text: text})
	}
	out.Files, out.Free, out.Total, out.SpaceKnown = slow.files, slow.free, slow.total, slow.spaceKnown
	out.Speech = slow.speech
	return &out, nil
}

// ForgetProcess takes an instance of a background process off the server
// checks (a worker removed for good), for the agency that runs the server.
func (s *Service) ForgetProcess(ctx context.Context, p authz.Principal, name, instance string) (SystemStatus, error) {
	var out SystemStatus
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		runs, err := s.runsServer(ctx, tx, p)
		if err != nil {
			return err
		}
		if !runs {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Only the agency that runs this server sees and changes its checks.")
		}
		gone, err := heartbeat.Forget(ctx, tx, name, instance)
		if err != nil {
			return err
		}
		if !gone {
			return apperr.NotFound("background process")
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "settings.server_process_forgotten", EntityType: "server", EntityID: name,
			Changes: map[string]any{"instance": instance}}); err != nil {
			return err
		}
		out, err = s.systemStatus(ctx, tx, p)
		return err
	})
	return out, err
}

// ForgetServerProcess handles POST /v1/settings/system/processes/forget.
func (h *HTTP) ForgetServerProcess(ctx context.Context, req api.ForgetServerProcessRequestObject) (api.ForgetServerProcessResponseObject, error) {
	st, err := h.svc.ForgetProcess(ctx, authz.MustFromContext(ctx), string(req.Body.Name), req.Body.Instance)
	if err != nil {
		return nil, err
	}
	return api.ForgetServerProcess200JSONResponse(systemToAPI(st)), nil
}

func serverToAPI(st *ServerChecks, out *api.SystemStatus) {
	out.Server.SetNull()
	if st == nil {
		return
	}
	sc := api.ServerChecks{Version: st.Version, Processes: []api.ServerProcess{}, Problems: []string{}}
	for _, p := range st.Processes {
		sp := api.ServerProcess{Name: api.ServerProcessName(p.Name), State: api.ServerProcessState(p.State)}
		sp.Instance.SetNull()
		sp.Version.SetNull()
		sp.StartedAt.SetNull()
		sp.SeenAt.SetNull()
		if p.State != alerts.NeverSeen {
			sp.Instance.Set(p.Instance)
			sp.Version.Set(p.Version)
			sp.StartedAt.Set(p.StartedAt)
			sp.SeenAt.Set(p.SeenAt)
		}
		sc.Processes = append(sc.Processes, sp)
	}
	sc.Files.SetNull()
	if st.Files != nil {
		sc.Files.Set(st.Files.Error())
	}
	sc.FreeBytes.SetNull()
	sc.TotalBytes.SetNull()
	if st.SpaceKnown {
		sc.FreeBytes.Set(bytesOf(st.Free))
		sc.TotalBytes.Set(bytesOf(st.Total))
	}
	sc.Speech.SetNull()
	if st.Speech != nil {
		sc.Speech.Set(*st.Speech)
	}
	for _, p := range st.Problems {
		sc.Problems = append(sc.Problems, p.Text)
	}
	out.Server.Set(sc)
}

func bytesOf(n uint64) int64 {
	if n > math.MaxInt64 {
		return math.MaxInt64
	}
	return int64(n)
}
