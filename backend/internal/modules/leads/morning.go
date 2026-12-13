package leads

// The morning search (1.179.0): once a day, when it is on, JobStreet is
// searched for the titles of the agency's newest open jobs through the
// company's provider (counted against its monthly cap); the ads found become
// leads and come into the inbox. It starts when someone who manages leads
// opens Leads › Today and it is due (no schedule of its own to keep), and
// runs once a day however many open it.

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// morningTitles is how many open jobs' titles a morning search looks for (one search each).
const morningTitles = 4

// defaultMorningRegion is where the morning search looks until it is set.
const defaultMorningRegion = "Malaysia"

// Jobs are the agency's jobs (the jobs module): the open ones, for the
// morning search, and those leads became.
type Jobs interface {
	// OpenTitles returns the titles of the newest open jobs, each once, at most limit.
	OpenTitles(ctx context.Context, tx pgx.Tx, limit int) ([]string, error)
	// Titles names the jobs leads became (1.188.0): those the caller may not see, or deleted, left out.
	Titles(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// UseJobs sets where the open jobs come from (internal/app).
func (m *Module) UseJobs(j Jobs) { m.service.jobs = j }

// MorningView is how the morning search stands today.
type MorningView struct {
	Enabled       bool
	Region, State string
	Titles        []string
	Found, Added  int
	Note          string
}

func morningOff(why string) error { return apperr.New(api.ErrorCodeLEADMORNINGOFF, why) }

const (
	morningIsOff  = "The morning search is off: turn it on in Leads › Today."
	morningNoJobs = "There are no open jobs to search JobStreet for."
)

func (s *Service) openTitles(ctx context.Context, tx pgx.Tx) ([]string, error) {
	if s.jobs == nil {
		return []string{}, nil
	}
	return s.jobs.OpenTitles(ctx, tx, morningTitles)
}

func morningSetting(ctx context.Context, q *store.Queries) (store.LeadMorningSetting, error) {
	row, err := q.GetMorningSetting(ctx)
	if database.IsNoRows(err) {
		return store.LeadMorningSetting{Region: defaultMorningRegion}, nil
	}
	return row, err
}

// morningIn says how the morning search stands on a day, in the caller's transaction.
func (s *Service) morningIn(ctx context.Context, tx pgx.Tx, p authz.Principal, day time.Time) (MorningView, error) {
	q := store.New(tx)
	set, err := morningSetting(ctx, q)
	if err != nil {
		return MorningView{}, err
	}
	out := MorningView{Enabled: set.Enabled, Region: set.Region, State: "off", Titles: []string{}}
	row, err := q.GetMorning(ctx, day)
	switch {
	case err == nil: // today's ran (or runs), even if it was turned off since
		out.State, out.Titles, out.Found, out.Added = row.Status, row.Titles, int(row.Found), int(row.Added)
		if row.Error != nil {
			out.Note = *row.Error
		} else if len(row.Warnings) > 0 {
			out.Note = row.Warnings[0]
		}
		return out, nil
	case !database.IsNoRows(err):
		return out, err
	case !set.Enabled:
		return out, nil
	}
	if out.Titles, err = s.openTitles(ctx, tx); err != nil {
		return out, err
	}
	out.State = "due"
	// The provider only: its key is read by the search itself (only owners and admins may read keys).
	search, err := setting(ctx, q)
	if err != nil {
		return out, err
	}
	if !isSearchAPI(search.Provider) {
		out.State = "unavailable"
		if ae, ok := apperr.As(errSearchOff(search.Provider)); ok {
			out.Note = ae.Message
		}
		return out, nil
	}
	// The month's searches used up: it cannot start (and is not tried each time Today opens).
	if used, err := q.SearchesUsed(ctx, s.month(time.Now())); err != nil {
		return out, err
	} else if used >= search.MonthlyCap {
		out.State = "unavailable"
		if ae, ok := apperr.As(limitReached(int(search.MonthlyCap))); ok {
			out.Note = ae.Message
		}
		return out, nil
	}
	if len(out.Titles) == 0 {
		out.State, out.Note = "unavailable", morningNoJobs
	}
	return out, nil
}

// SaveMorningSetting turns the morning search on or off and says where it looks.
func (s *Service) SaveMorningSetting(ctx context.Context, p authz.Principal, enabled bool, region string) (MorningView, error) {
	region = squeeze(region)
	if n := len([]rune(region)); n < 1 || n > 60 {
		var errs apperr.FieldErrors
		errs.Add("region", "type where to look (1 to 60 letters)")
		return MorningView{}, errs.Err()
	}
	var out MorningView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		before, err := morningSetting(ctx, q)
		if err != nil {
			return err
		}
		if _, err := q.PutMorningSetting(ctx, store.PutMorningSettingParams{Enabled: enabled, Region: region}); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "lead_morning_setting.changed", EntityType: "lead_morning_setting", EntityID: p.TenantID,
			Changes: audit.Diff(map[string]any{"enabled": before.Enabled, "region": before.Region}, map[string]any{"enabled": enabled, "region": region})}); err != nil {
			return err
		}
		out, err = s.morningIn(ctx, tx, p, s.today(time.Now()))
		return err
	})
	return out, err
}

// StartMorning starts today's morning search (once a day: again, today's is returned).
func (s *Service) StartMorning(ctx context.Context, p authz.Principal) (MorningView, error) {
	day := s.today(time.Now())
	var out MorningView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.GetMorning(ctx, day); err == nil {
			var err error
			out, err = s.morningIn(ctx, tx, p, day)
			return err
		} else if !database.IsNoRows(err) {
			return err
		}
		set, err := morningSetting(ctx, q)
		if err != nil {
			return err
		}
		if !set.Enabled {
			return morningOff(morningIsOff)
		}
		search, err := setting(ctx, q)
		if err != nil {
			return err
		}
		if !isSearchAPI(search.Provider) {
			return errSearchOff(search.Provider)
		}
		if used, err := q.SearchesUsed(ctx, s.month(time.Now())); err != nil {
			return err
		} else if used >= search.MonthlyCap {
			return limitReached(int(search.MonthlyCap))
		}
		titles, err := s.openTitles(ctx, tx)
		if err != nil {
			return err
		}
		if len(titles) == 0 {
			return morningOff(morningNoJobs)
		}
		if err := q.DeleteOldMornings(ctx, day.AddDate(0, 0, -30)); err != nil {
			return err
		}
		row, err := q.InsertMorning(ctx, store.InsertMorningParams{Day: day, Region: set.Region, Titles: titles})
		if database.IsNoRows(err) { // started at the same moment by someone else
			out, err = s.morningIn(ctx, tx, p, day)
			return err
		}
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindLeadMorningSearch,
			api.LeadMorningSearchJob{Day: openapi_types.Date{Time: day}}); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "lead_morning.started", EntityType: "lead_morning", EntityID: day.Format(time.DateOnly),
			Changes: map[string]any{"titles": strings.Join(titles, ", "), "region": set.Region, "provider": search.Provider}}); err != nil {
			return err
		}
		out, err = s.morningIn(ctx, tx, p, row.Day)
		return err
	})
	return out, err
}
