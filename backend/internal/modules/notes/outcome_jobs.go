package notes

// Learning the outcome model (1.195.0). Once a week (call_outcome.gather,
// one for the whole server, in the first company's queue; hp call-outcomes
// learn queues one now) the calls saved with an outcome are gathered from
// every company on the server, each in a transaction scoped to it as the
// system (the owner allows learning from all of them): never a sensitive
// note (nor a whole call as recorded), a record in the Bin or a candidate
// who withdrew consent (Learnable, from internal/app); salary, money and
// numbers taken out. Once there are enough, they go to the AI worker
// (call_outcome.train), which reads each with the meaning model and fits a
// small classifier, checked on calls held out; only numbers come back
// (call_outcome.trained) and are kept for the whole server. Counts are
// logged, never words.

import (
	"context"
	"crypto/rand"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Learnable says which of these records' calls may be learned from (in the
// caller's transaction, as the system): not in the Bin, and for candidates
// only those who did not withdraw consent.
type Learnable func(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) (map[string]bool, error)

// example is a call learned from.
type example struct {
	text, outcome string
	at            time.Time
}

// gather handles call_outcome.gather, with a transaction per company: the
// calls with an outcome, newest first, sent to be learned from when there
// are enough; the next gather a week later.
func (s *Service) gather(ctx context.Context, job jobqueue.Job) error {
	tenants, err := store.New(s.pool).OutcomeTenants(ctx)
	if err != nil {
		return err
	}
	var all []example
	for _, tenant := range tenants {
		err := database.InTx(ctx, s.pool, authz.System(tenant), func(tx pgx.Tx) error {
			got, err := s.examplesIn(ctx, tx)
			all = append(all, got...)
			return err
		})
		if err != nil {
			return err
		}
	}
	slices.SortStableFunc(all, func(a, b example) int { return b.at.Compare(a.at) })
	all = all[:min(len(all), MaxOutcomeExamples)]
	enough := len(all) >= MinOutcomeExamples
	return database.InTx(ctx, s.pool, authz.System(job.TenantID), func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.OutcomeGathered(ctx, store.OutcomeGatheredParams{Examples: int32(len(all)), Enough: enough}); err != nil { //nolint:gosec // at most MaxOutcomeExamples
			return err
		}
		batch := ""
		if enough {
			batch = rand.Text()
			train := api.CallOutcomeTrainJob{Batch: batch, Minimum: MinOutcomeExamples, Examples: make([]api.CallOutcomeExample, len(all))}
			for i, e := range all {
				train.Examples[i] = api.CallOutcomeExample{Text: e.text, Outcome: api.CallOutcome(e.outcome)}
			}
			if _, err := jobqueue.Enqueue(ctx, tx, job.TenantID, api.JobKindCallOutcomeTrain, train); err != nil {
				return err
			}
		}
		if _, err := queueGather(ctx, tx, job.TenantID, &job.ID); err != nil {
			return err
		}
		logx.From(ctx).Info("calls with an outcome gathered", "companies", len(tenants), "calls", len(all), "enough", enough, "batch", batch)
		return nil
	})
}

// examplesIn reads a company's calls with an outcome that may be learned
// from, as they are learned (LearnText).
func (s *Service) examplesIn(ctx context.Context, tx pgx.Tx) ([]example, error) {
	rows, err := store.New(tx).OutcomeExamples(ctx, MaxOutcomeExamples)
	if err != nil || len(rows) == 0 || s.learnable == nil {
		return nil, err
	}
	ids := map[string][]string{}
	for _, r := range rows {
		ids[r.SubjectType] = append(ids[r.SubjectType], r.SubjectID)
	}
	keep := map[string]map[string]bool{}
	for kind, list := range ids {
		if keep[kind], err = s.learnable(ctx, tx, kind, list); err != nil {
			return nil, err
		}
	}
	var out []example
	for _, r := range rows {
		if !keep[r.SubjectType][r.SubjectID] {
			continue
		}
		if text := LearnText(r.Body); text != "" {
			out = append(out, example{text: text, outcome: r.Outcome, at: r.CreatedAt})
		}
	}
	return out, nil
}

// saveTrained handles call_outcome.trained: the model learned is kept for
// the whole server, suggesting only when it learned from enough calls and
// beat always naming the most common outcome on those held out.
func (s *Service) saveTrained(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CallOutcomeTrainedJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	labels := make([]string, 0, len(in.Labels))
	for _, l := range in.Labels {
		if slices.Contains(Outcomes, string(l)) && !slices.Contains(labels, string(l)) {
			labels = append(labels, string(l))
		}
	}
	whole := len(labels) == len(in.Labels) && len(in.Weights) == len(labels) && len(in.Bias) == len(labels)
	for _, w := range in.Weights {
		whole = whole && len(w) == Dimensions
	}
	if in.Unavailable || !whole {
		labels, in.Weights, in.Bias = []string{}, nil, nil
	}
	weights := make([][]float32, len(in.Weights))
	for i, w := range in.Weights {
		weights[i] = w
	}
	active := len(labels) >= 2 && in.Examples >= MinOutcomeExamples && BeatsBaseline(float64(in.Accuracy), float64(in.Baseline))
	accuracy, baseline := in.Accuracy, in.Baseline
	err := store.New(tx).SaveOutcomeModel(ctx, store.SaveOutcomeModelParams{
		Model: optional(in.Model), Labels: labels, Weights: Flatten(weights), Bias: append([]float32{}, in.Bias...),
		Learned: int32(min(max(in.Examples, 0), MaxOutcomeExamples)), HeldOut: int32(min(max(in.HeldOut, 0), MaxOutcomeExamples)), //nolint:gosec // capped
		Accuracy: &accuracy, Baseline: &baseline, Active: active,
	})
	if err != nil {
		return err
	}
	logx.From(ctx).Info("call outcome model learned", "batch", in.Batch, "calls", in.Examples, "held_out", in.HeldOut,
		"accuracy", in.Accuracy, "baseline", in.Baseline, "outcomes", len(labels), "suggests", active, "unavailable", in.Unavailable)
	return nil
}

// queueGather queues the next gather when it is due (none waiting other
// than running, the job asking).
func queueGather(ctx context.Context, tx pgx.Tx, tenantID string, running *string) (bool, error) {
	due, err := store.New(tx).OutcomeGatherDue(ctx, running)
	if database.IsNoRows(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, err = jobqueue.EnqueueAt(ctx, tx, tenantID, api.JobKindCallOutcomeGather, api.CallOutcomeGatherJob{RunAt: due.UTC().Truncate(time.Second)}, due)
	return err == nil, err
}

// firstTenant is the company whose queue runs the server's gather ("" when
// there is none yet).
func (s *Service) firstTenant(ctx context.Context) (string, error) {
	tenants, err := store.New(s.pool).OutcomeTenants(ctx)
	if err != nil || len(tenants) == 0 {
		return "", err
	}
	return tenants[0], nil
}
