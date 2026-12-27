package pipeline

// What reports read: moves to a stage by a person (CVs sent are moves to
// submitted), and the applications now at some stages (the revenue forecast).

import (
	"context"
	"math"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
)

// MovedBy is an application moved to a stage by a person.
type MovedBy struct {
	By, CandidateID, ApplicationID, JobID string
	At                                    time.Time
}

// MovesTo returns the moves to stage in [from, to) made by a person (not by
// the app): by these people, or anyone when none, in the caller's
// transaction.
func (m *Module) MovesTo(ctx context.Context, tx pgx.Tx, stage string, from, to time.Time, by []string) ([]MovedBy, error) {
	rows, err := store.New(tx).MovesToStageBetween(ctx, store.MovesToStageBetweenParams{Stage: stage, FromTime: from, ToTime: to, UserIds: nonNil(by)})
	if err != nil {
		return nil, err
	}
	if len(rows) >= MaxReportMoves {
		return nil, ErrTooManyMoves
	}
	apps, err := applicationsNow(ctx, tx, rows, func(r store.MovesToStageBetweenRow) string { return r.ApplicationID })
	if err != nil {
		return nil, err
	}
	out := make([]MovedBy, 0, len(rows))
	for _, r := range rows {
		if a, ok := apps[r.ApplicationID]; ok {
			out = append(out, MovedBy{By: r.ChangedBy, CandidateID: a.CandidateID, ApplicationID: a.ID, JobID: a.JobOrderID, At: r.ChangedAt})
		}
	}
	return out, nil
}

// CategoryMove is a user moving an application into a stage of a category.
type CategoryMove struct {
	By, ApplicationID, CandidateID, JobID, Category string
	At                                              time.Time
}

// MovesToCategory returns the moves into a stage category (from another
// category or none) from one instant to another, by these people (anyone when
// none), in the caller's transaction. A move recorded without a category
// (before categories) is in its stage's first.
func (m *Module) MovesToCategory(ctx context.Context, tx pgx.Tx, from, to time.Time, by []string) ([]CategoryMove, error) {
	rows, err := store.New(tx).MovesToCategoryBetween(ctx, store.MovesToCategoryBetweenParams{FromTime: from, ToTime: to, UserIds: nonNil(by)})
	if err != nil {
		return nil, err
	}
	if len(rows) >= MaxReportMoves {
		return nil, ErrTooManyMoves
	}
	apps, err := applicationsNow(ctx, tx, rows, func(r store.MovesToCategoryBetweenRow) string { return r.ApplicationID })
	if err != nil {
		return nil, err
	}
	cats, _, err := categories(ctx, tx)
	if err != nil {
		return nil, err
	}
	history := historyOf(cats)
	var out []CategoryMove
	for _, r := range rows {
		a, seen := apps[r.ApplicationID]
		into := history.categoryOf(r.ToStage, r.ToCategory)
		was := ""
		if r.FromStage != nil {
			was = history.categoryOf(*r.FromStage, r.FromCategory)
		}
		if !seen || into == "" || into == was {
			continue
		}
		out = append(out, CategoryMove{By: r.ChangedBy, ApplicationID: a.ID, CandidateID: a.CandidateID, JobID: a.JobOrderID, Category: into, At: r.ChangedAt})
	}
	return out, nil
}

// AtStages returns the applications now at any of stages (at most 5,000),
// with their job, candidate, category and version, in the caller's
// transaction. Those that stand as JobAdder had them only on open jobs, and
// not once placed: old ones are done with, and a fee was invoiced there.
func (m *Module) AtStages(ctx context.Context, tx pgx.Tx, stages []string) ([]Brief, error) {
	open, err := m.service.jobs.OpenJobs(ctx, tx, math.MaxInt32, nil)
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(open))
	for i, j := range open {
		ids[i] = j.ID
	}
	rows, err := store.New(tx).ApplicationsAtStages(ctx, store.ApplicationsAtStagesParams{Stages: stages, OpenJobs: ids})
	if err != nil {
		return nil, err
	}
	views, err := m.service.views(ctx, tx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]Brief, len(views))
	for i, v := range views {
		out[i] = Brief{ID: v.ID, Stage: v.Stage, JobID: v.JobID, JobTitle: v.JobTitle, CompanyName: v.CompanyName, CandidateID: v.CandidateID, CandidateName: v.CandidateName,
			Version: v.Version}
		if v.Category != nil {
			out[i].Category = *v.Category
		}
	}
	return out, nil
}
