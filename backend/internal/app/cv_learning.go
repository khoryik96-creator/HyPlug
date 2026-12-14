package app

// The CV reader learns from corrections (1.194.0), from every company on
// the server: a training run (the worker's upkeep, once a week once the
// server has enough corrections; hp cv-learn any time) gathers each
// company's reviewed CVs (each candidate's newest) with the values their
// candidates hold now, leaving out candidates who withdrew consent and
// anything in the Bin, and queues them for the AI worker to turn into
// numbers (documents/learning.go).
// hp cv-accuracy counts how often readings say what candidates hold now.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/privacy"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// CVLearnOptions say how a training run starts.
type CVLearnOptions struct {
	// By is documents.LearnWeekly (only when due: none started in the last
	// week, and the server has enough corrections) or documents.LearnByHand.
	By string
	// MinCorrections the scorer needs before readings use it (0: documents.LearnMinCorrections).
	MinCorrections int
	// Companies learns from these companies' CVs only (tests); nil for every company's.
	Companies []string
}

// CVLearnQueued is what a run queued: the CVs, the corrections among their
// values and the batches; Run is "" when none started.
type CVLearnQueued struct {
	Run                       string
	CVs, Corrections, Batches int
}

// QueueCVLearning starts a training run and queues every company's examples.
func QueueCVLearning(ctx context.Context, pool *pgxpool.Pool, o CVLearnOptions) (CVLearnQueued, error) {
	var out CVLearnQueued
	minimum := o.MinCorrections
	if minimum <= 0 {
		minimum = documents.LearnMinCorrections
	}
	tenants, total, err := documents.LearningTenants(ctx, pool)
	if err != nil {
		return out, err
	}
	if o.Companies != nil {
		tenants = slices.DeleteFunc(tenants, func(id string) bool { return !slices.Contains(o.Companies, id) })
	}
	if len(tenants) == 0 || (o.By == documents.LearnWeekly && total < minimum) {
		return out, nil // nothing to learn from yet
	}
	if err := database.InTx(ctx, pool, authz.System(tenants[0]), func(tx pgx.Tx) error {
		out.Run, err = documents.StartLearning(ctx, tx, o.By, minimum)
		return err
	}); err != nil || out.Run == "" {
		return out, err
	}
	per := documents.LearnPerCompany(len(tenants))
	for _, tenant := range tenants {
		if err := database.InTx(ctx, pool, authz.System(tenant), func(tx pgx.Tx) error { return queueCompanyExamples(ctx, tx, tenant, per, &out) }); err != nil {
			return out, err
		}
	}
	last := tenants[len(tenants)-1]
	return out, database.InTx(ctx, pool, authz.System(last), func(tx pgx.Tx) error {
		return documents.LearningQueued(ctx, tx, last, out.Run, out.Batches, out.CVs, out.Corrections)
	})
}

// queueCompanyExamples queues tx's company's examples (its newest per) for out's run.
func queueCompanyExamples(ctx context.Context, tx pgx.Tx, tenant string, per int, out *CVLearnQueued) error {
	cvs, err := documents.LearningCVs(ctx, tx, per)
	if err != nil || len(cvs) == 0 {
		return err
	}
	ids := make([]string, len(cvs))
	for i, cv := range cvs {
		ids[i] = cv.CandidateID
	}
	holds, err := candidates.CVLearnValues(ctx, tx, ids) // those in the Bin left out
	if err != nil {
		return err
	}
	withdrawn, err := privacy.WithdrawnAmong(ctx, tx, ids)
	if err != nil {
		return err
	}
	var examples []api.CvReaderExample
	seen := map[string]bool{}
	for _, cv := range cvs {
		values, ok := holds[cv.CandidateID]
		if !ok || withdrawn[cv.CandidateID] || seen[cv.CandidateID] {
			continue
		}
		// One CV per candidate, their newest: the values they hold now are its,
		// and another of their CVs (often much the same) held out to check the
		// scorer would be checked on what it was trained on.
		seen[cv.CandidateID] = true
		values[documents.HoldsWorkAuthorization] = values[candidates.LearnWorkAuthorization]
		ex, corrections, ok := documents.LearningExample(cv, values, out.CVs+len(examples))
		if !ok {
			continue
		}
		examples = append(examples, ex)
		out.Corrections += corrections
	}
	n, err := documents.QueueLearnBatches(ctx, tx, tenant, out.Run, out.Batches, examples)
	out.Batches += n
	out.CVs += len(examples)
	return err
}

// CVLearnState is how far a training run is (hp cv-learn waits on it).
func CVLearnState(ctx context.Context, pool *pgxpool.Pool, run string) (documents.LearningRun, error) {
	var out documents.LearningRun
	tenants, _, err := documents.LearningTenants(ctx, pool)
	if err != nil || len(tenants) == 0 {
		return out, err
	}
	err = database.InTx(ctx, pool, authz.System(tenants[0]), func(tx pgx.Tx) error {
		out, err = documents.LearningRunState(ctx, tx, run)
		return err
	})
	return out, err
}

// CVAccuracyReport is what hp cv-accuracy found (documents.CountAccuracy).
type CVAccuracyReport = documents.AccuracyReport

// CVAccuracy counts, over a company's reviewed CVs (tenant; "" for every
// company's), how often their readings say what the candidates hold now.
// Each company's are counted in its own transaction: only the counts leave it.
func CVAccuracy(ctx context.Context, admin *pgxpool.Pool, tenant string) (CVAccuracyReport, error) {
	var report CVAccuracyReport
	err := eachCompany(ctx, admin, tenant, func(_ string, tx pgx.Tx) error {
		read, err := documents.AccuracyItems(ctx, tx)
		if err != nil || len(read) == 0 {
			return err
		}
		ids := make([]string, len(read))
		for i, it := range read {
			ids[i] = it.CandidateID
		}
		values, err := candidates.CVLearnValues(ctx, tx, ids)
		if err != nil {
			return err
		}
		var items []documents.AccuracyItem
		for _, it := range read {
			if v, ok := values[it.CandidateID]; ok {
				v[documents.HoldsWorkAuthorization] = v[candidates.LearnWorkAuthorization]
				it.Holds = v
				items = append(items, it)
			}
		}
		report.Add(documents.CountAccuracy(items))
		return nil
	})
	return report, err
}
