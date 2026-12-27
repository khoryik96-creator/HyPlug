package app

// Adapters giving the reports module other modules' records, in its own types.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports"
)

type reportApplications struct{ pipeline *pipeline.Module }

func (a reportApplications) Facts(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]reports.Application, error) {
	facts, err := a.pipeline.Facts(ctx, tx, from, to)
	err = tooMuch(err)
	out := make([]reports.Application, len(facts))
	for i, f := range facts {
		out[i] = reports.Application{CandidateID: f.CandidateID, Channel: f.Channel, Stages: f.Stages, Categories: f.Categories}
	}
	return out, err
}

func (a reportApplications) Categories(ctx context.Context, tx pgx.Tx) ([]reports.Category, error) {
	cats, err := a.pipeline.CategoriesIn(ctx, tx)
	out := make([]reports.Category, len(cats))
	for i, c := range cats {
		out[i] = reports.Category{Key: c.Key, Label: c.Label, Kind: c.Kind}
	}
	return out, err
}

func (a reportApplications) FirstPlaced(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]reports.Placed, error) {
	placed, err := a.pipeline.FirstPlaced(ctx, tx, from, to)
	err = tooMuch(err)
	out := make([]reports.Placed, len(placed))
	for i, p := range placed {
		out[i] = reports.Placed{JobID: p.JobID, CreatedAt: p.CreatedAt, PlacedAt: p.PlacedAt}
	}
	return out, err
}

func jobFirsts(firsts []pipeline.JobFirst, err error) ([]reports.JobFirst, error) {
	err = tooMuch(err)
	out := make([]reports.JobFirst, len(firsts))
	for i, f := range firsts {
		out[i] = reports.JobFirst{JobID: f.JobID, At: f.At}
	}
	return out, err
}

func (a reportApplications) FirstCVs(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]reports.JobFirst, error) {
	return jobFirsts(a.pipeline.FirstSubmitted(ctx, tx, from, to))
}

func (a reportApplications) FirstPlacements(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]reports.JobFirst, error) {
	return jobFirsts(a.pipeline.FirstPlacedJobs(ctx, tx, from, to))
}

func (a reportApplications) JobsMovedToBefore(ctx context.Context, tx pgx.Tx, stage string, jobIDs []string, before time.Time) (map[string]bool, error) {
	return a.pipeline.JobsMovedToBefore(ctx, tx, stage, jobIDs, before)
}

// reportCVEmails gives reports the CVs emailed from a candidate on a job, by
// job (the emails module keeps the application, the pipeline its job).
type reportCVEmails struct {
	emails   *emails.Module
	pipeline *pipeline.Module
}

func (a reportCVEmails) OnJobs(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]reports.JobFirst, error) {
	sent, err := a.emails.CVsEmailedOnApplications(ctx, tx, from, to)
	if err != nil {
		return nil, tooMuch(err)
	}
	ids := make([]string, len(sent))
	for i, s := range sent {
		ids[i] = s.ApplicationID
	}
	jobOf, err := a.pipeline.JobsOf(ctx, tx, ids)
	out := make([]reports.JobFirst, 0, len(sent))
	for _, s := range sent {
		if job, ok := jobOf[s.ApplicationID]; ok {
			out = append(out, reports.JobFirst{JobID: job, At: s.At})
		}
	}
	return out, err
}

func (a reportCVEmails) JobsBefore(ctx context.Context, tx pgx.Tx, jobIDs []string, before time.Time) (map[string]bool, error) {
	out := map[string]bool{}
	if len(jobIDs) == 0 {
		return out, nil
	}
	apps, err := a.pipeline.ApplicationsOf(ctx, tx, nil, jobIDs)
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(apps))
	for i, app := range apps {
		ids[i] = app.ID
	}
	emailed, err := a.emails.CVEmailedBefore(ctx, tx, ids, before)
	for _, app := range apps {
		if emailed[app.ID] {
			out[app.JobID] = true
		}
	}
	return out, err
}

func (a reportApplications) CategoriesReached(ctx context.Context, tx pgx.Tx, ids []string) (map[string][]reports.Reach, error) {
	reached, err := a.pipeline.CategoriesReached(ctx, tx, ids)
	out := make(map[string][]reports.Reach, len(reached))
	for app, rs := range reached {
		for _, r := range rs {
			out[app] = append(out[app], reports.Reach{Category: r.Category, At: r.At})
		}
	}
	return out, err
}

type reportSources struct{ candidates *candidates.Module }

func (a reportSources) Sources(ctx context.Context, tx pgx.Tx, ids []string) (map[string]*string, error) {
	briefs, err := a.candidates.Briefs(ctx, tx, ids)
	out := make(map[string]*string, len(briefs))
	for id, b := range briefs {
		out[id] = b.Source
	}
	return out, err
}

type reportJobs struct{ jobs *jobs.Module }

func (a reportJobs) Jobs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]reports.Job, error) {
	briefs, err := a.jobs.Briefs(ctx, tx, ids)
	out := make(map[string]reports.Job, len(briefs))
	for id, b := range briefs {
		out[id] = reports.Job{Title: b.Title, Opened: b.CreatedAt, OwnerID: b.OwnerID}
	}
	return out, err
}

type reportPlacements struct{ placements *placements.Module }

func (a reportPlacements) Facts(ctx context.Context, tx pgx.Tx, fromDay, toDay time.Time) ([]reports.Placement, error) {
	facts, err := a.placements.Facts(ctx, tx, fromDay, toDay)
	err = tooMuch(err)
	out := make([]reports.Placement, len(facts))
	for i, f := range facts {
		out[i] = reports.Placement{ApplicationID: f.ApplicationID, RecruiterID: f.RecruiterID, Status: f.Status, FeeAmount: f.FeeAmount,
			FeeCurrency: f.FeeCurrency, StartDate: f.StartDate, RecordedAt: f.RecordedAt}
	}
	return out, err
}
