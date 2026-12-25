package matching

// The AI checks new profiles against the open jobs by itself (1.252.0): the
// company's setting (on by default, with a daily cap of pairs), what room
// is left today and in the AI limit, and the queue of profiles whose CV
// was just read. Its readings land where the scope check's do.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// AutoCheck is the company's choice for the AI's automatic check, and how
// much of today's cap it used.
type AutoCheck struct {
	Enabled      bool
	DailyPairs   int
	CheckedToday int
	AIOn         bool
	Version      int
	UpdatedAt    *time.Time
	Learning     Learning // what possible candidates learned from the AI's scores
}

func (s *Service) autoSetting(ctx context.Context, tx pgx.Tx) (AutoCheck, error) {
	out := AutoCheck{Enabled: true, DailyPairs: autoDailyPairs}
	rows, err := store.New(tx).GetAutoSetting(ctx)
	if err != nil || len(rows) == 0 {
		return out, err
	}
	r := rows[0]
	at := r.UpdatedAt
	return AutoCheck{Enabled: r.Enabled, DailyPairs: int(r.DailyPairs), Version: int(r.Version), UpdatedAt: &at}, nil
}

// AutoCheckSettings returns the company's choice, today's use and whether an AI is set up.
func (s *Service) AutoCheckSettings(ctx context.Context, p authz.Principal) (AutoCheck, error) {
	var out AutoCheck
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.autoView(ctx, tx)
		return err
	})
	return out, err
}

func (s *Service) autoView(ctx context.Context, tx pgx.Tx) (AutoCheck, error) {
	out, err := s.autoSetting(ctx, tx)
	if err != nil {
		return out, err
	}
	n, err := store.New(tx).AutoPairsToday(ctx)
	if err != nil {
		return out, err
	}
	out.CheckedToday = int(n)
	if out.Learning, err = s.learning(ctx, tx); err != nil {
		return out, err
	}
	_, out.AIOn, err = s.deps.AI.Access(ctx, tx)
	return out, err
}

// SetAutoCheck saves the company's choice (version: the one loaded, 0 before first saved).
func (s *Service) SetAutoCheck(ctx context.Context, p authz.Principal, enabled bool, dailyPairs, version int) (AutoCheck, error) {
	if dailyPairs < 0 || dailyPairs > 5000 {
		return AutoCheck{}, apperr.Validation(apperr.FieldErrors{{Field: "dailyPairs", Message: "from 0 to 5,000 a day"}})
	}
	var out AutoCheck
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		params := store.UpdateAutoSettingParams{Enabled: enabled, DailyPairs: int32(dailyPairs), Version: int32(version)} //nolint:gosec // checked above
		var n int64
		var err error
		if version == 0 {
			n, err = q.InsertAutoSetting(ctx, store.InsertAutoSettingParams{Enabled: enabled, DailyPairs: params.DailyPairs})
		} else {
			n, err = q.UpdateAutoSetting(ctx, params)
		}
		if err != nil {
			return err
		}
		if n == 0 {
			return apperr.StaleVersion("automatic AI check setting")
		}
		if !enabled {
			if err := q.ClearAutoProfiles(ctx); err != nil {
				return err
			}
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "matching.auto_check_set", EntityType: "tenant", EntityID: p.TenantID,
			Changes: map[string]any{"enabled": enabled, "dailyPairs": dailyPairs}}); err != nil {
			return err
		}
		out, err = s.autoView(ctx, tx)
		return err
	})
	return out, err
}

// autoRoom is what the automatic check may send now: the AI to use, the
// pairs left in today's cap and the AI answers the limits leave room for;
// ok is false (and nothing is sent) with no AI, the setting off, today's
// cap or the AI limit reached.
func (s *Service) autoRoom(ctx context.Context, tx pgx.Tx, tenantID string) (ai *api.AiAccess, pairs int, slots int64, ok bool, err error) {
	ai, on, err := s.deps.AI.Access(ctx, tx)
	if err != nil || !on {
		return nil, 0, 0, false, err
	}
	set, err := s.autoSetting(ctx, tx)
	if err != nil || !set.Enabled {
		return nil, 0, 0, false, err
	}
	// Runs in parallel (several workers, the hourly check) would each read
	// the whole of what is left today: one at a time, to the end of the
	// transaction that spends it.
	q := store.New(tx)
	if err := q.LockAutoCheck(ctx); err != nil {
		return nil, 0, 0, false, err
	}
	today, err := q.AutoPairsToday(ctx)
	if err != nil {
		return nil, 0, 0, false, err
	}
	if pairs = set.DailyPairs - int(today); pairs <= 0 {
		return nil, 0, 0, false, nil
	}
	if slots, err = s.allowanceSlots(ctx, tx, tenantID, "talent_search"); err != nil {
		return nil, 0, 0, false, skipIfExpected(err) // the AI limit reached: quietly not, the ranking by meaning stands
	}
	return ai, pairs, slots, true, nil
}

// queueProfileCheck notes a candidate whose CV was just read, to be checked
// against the open jobs a few minutes later, unless the check cannot run
// (no AI, off, the cap or limit reached) or they withdrew consent. autoRoom
// takes the company's lock, so two CVs read at once queue one run.
func (s *Service) queueProfileCheck(ctx context.Context, tx pgx.Tx, tenantID, candidateID string) error {
	if _, _, _, ok, err := s.autoRoom(ctx, tx, tenantID); err != nil || !ok {
		return err
	}
	if no, err := s.consentWithdrawn(ctx, tx, candidateID); err != nil || no {
		return err
	}
	if err := store.New(tx).QueueAutoProfile(ctx, candidateID); err != nil {
		return err
	}
	active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindMatchAutoProfiles}, "run", string(api.MatchAutoProfilesJobRunProfiles))
	if err != nil || active {
		return err // the one waiting checks them too (it runs when the first is due, and again for the rest)
	}
	_, err = jobqueue.EnqueueAt(ctx, tx, tenantID, api.JobKindMatchAutoProfiles,
		api.MatchAutoProfilesJob{Run: api.MatchAutoProfilesJobRunProfiles}, s.now().Add(autoProfileDelay))
	return err
}

// autoProfiles handles match.auto_profiles: the profiles waiting long
// enough are checked against the open jobs (auto_profiles.go), and the run
// is queued again for those still waiting.
func (s *Service) autoProfiles(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	q := store.New(tx)
	ai, pairs, slots, ok, err := s.autoRoom(ctx, tx, job.TenantID)
	if err != nil {
		return err
	}
	if !ok {
		return q.ClearAutoProfiles(ctx) // switched off or used up meanwhile: the ranking by meaning stands
	}
	due, err := q.DueAutoProfiles(ctx, store.DueAutoProfilesParams{Before: s.now().Add(-autoProfileDelay), RowLimit: autoProfilesPerRun})
	if err != nil {
		return err
	}
	if len(due) > 0 {
		if err := s.checkProfiles(ctx, tx, job.TenantID, ai, due, pairs, slots); err != nil {
			return err
		}
		if err := q.DoneAutoProfiles(ctx, due); err != nil {
			return err
		}
	}
	next, err := q.NextAutoProfile(ctx)
	if err != nil || len(next) == 0 {
		return err
	}
	// Another run on its way checks them: one chain, not one per run that raced.
	other, err := jobqueue.ActiveBesides(ctx, tx, []api.JobKind{api.JobKindMatchAutoProfiles}, "run", string(api.MatchAutoProfilesJobRunProfiles), job.ID)
	if err != nil || other {
		return err
	}
	at := next[0].Add(autoProfileDelay)
	if at.Before(s.now()) {
		at = s.now()
	}
	_, err = jobqueue.EnqueueAt(ctx, tx, job.TenantID, api.JobKindMatchAutoProfiles, api.MatchAutoProfilesJob{Run: api.MatchAutoProfilesJobRunProfiles}, at)
	return err
}
