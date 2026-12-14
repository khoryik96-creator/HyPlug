package notes

// Outcome suggestions (1.195.0): while a call is being saved, its note's
// words (salary, money and numbers taken out) are read by the meaning model
// on this server (the AI worker) and weighed by the outcome model learned
// from past calls (outcome_jobs.go). Only once the server learned from
// enough calls; the suggestion is kept an hour for whoever asked, the
// outcome only, never the words. Nothing is saved on the note by it.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ratelimit"
)

// Suggestion is an outcome suggested for a call being saved.
type Suggestion struct {
	ID      string // "" when there is nothing to suggest at once
	Status  string // reading, done or none
	Outcome string // done only
}

const (
	suggestReading = "reading"
	suggestDone    = "done"
	suggestNone    = "none"
)

// SuggestPerMinute and SuggestPerDay are the most suggestions one person has
// read by the meaning model: the app asks only once the words grew by a few,
// so more is a script, which would hold up searches on the AI worker's
// meaning slot. Beyond them, nothing is suggested (it is only a help).
const (
	SuggestPerMinute = 20
	SuggestPerDay    = 1000
)

func suggestionLimiter(now func() time.Time) *ratelimit.Limiter {
	return ratelimit.New(now, ratelimit.Limit{Window: time.Minute, Max: SuggestPerMinute}, ratelimit.Limit{Window: 24 * time.Hour, Max: SuggestPerDay})
}

// Suggest asks for the outcome of a call being saved, from its note so far:
// none at once for a kind of note without an outcome, with too few words,
// while the server has no usable outcome model (too few calls learned
// from), or once p asked for more than SuggestPerMinute (SuggestPerDay);
// else it is read by the meaning model (ask for it until done or none).
func (s *Service) Suggest(ctx context.Context, p authz.Principal, kind, text string) (Suggestion, error) {
	none := Suggestion{Status: suggestNone}
	words := SuggestText(text)
	if !TakesOutcome(kind) || words == "" {
		return none, nil
	}
	out := none
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		m, err := loadOutcomeModel(ctx, q)
		if err != nil || !m.Usable() {
			return err
		}
		if s.suggestions != nil && !s.suggestions.Allow(p.TenantID+"/"+p.UserID) {
			return nil // asked too often: nothing read, nothing suggested
		}
		if err := q.DeleteOldOutcomeSuggestions(ctx); err != nil {
			return err
		}
		id, err := q.InsertOutcomeSuggestion(ctx)
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindCallOutcomeSuggest, api.CallOutcomeSuggestJob{SuggestionId: id, Text: words}); err != nil {
			return err
		}
		out = Suggestion{ID: id, Status: suggestReading}
		// Who asked, for which kind of call; never the words.
		return audit.Record(ctx, tx, audit.Entry{Action: "note.outcome_suggestion_asked", EntityType: "call_outcome_suggestion", EntityID: id,
			Changes: map[string]any{"kind": kind}})
	})
	return out, err
}

// GetSuggestion returns one of the person's own suggestions.
func (s *Service) GetSuggestion(ctx context.Context, p authz.Principal, id string) (Suggestion, error) {
	var out Suggestion
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).MyOutcomeSuggestion(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("suggestion")
		}
		if err != nil {
			return err
		}
		out = Suggestion{ID: row.ID, Status: row.Status, Outcome: deref(row.Outcome)}
		return nil
	})
	return out, err
}

// saveSuggested handles call_outcome.suggested: the note's meaning weighed
// by the outcome model, and the outcome kept when it is sure enough (none
// otherwise, or when the meaning model is not installed).
func (s *Service) saveSuggested(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CallOutcomeSuggestedJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.LockOutcomeSuggestion(ctx, in.SuggestionId)
	if database.IsNoRows(err) {
		return nil // over an hour old: deleted meanwhile
	}
	if err != nil {
		return err
	}
	if row.Status != suggestReading {
		return nil // answered already
	}
	outcome := ""
	if !in.Unavailable && in.Vector != nil {
		m, err := loadOutcomeModel(ctx, q)
		if err != nil {
			return err
		}
		outcome, _ = m.Suggest(in.Model, *in.Vector)
	}
	status := suggestNone
	if outcome != "" {
		status = suggestDone
	}
	return q.FinishOutcomeSuggestion(ctx, store.FinishOutcomeSuggestionParams{ID: row.ID, Status: status, Outcome: optional(outcome)})
}

// suggestDead handles a call_outcome.suggest job given up: nothing to suggest.
func (s *Service) suggestDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.CallOutcomeSuggestJob
	if err := job.Decode(&in); err != nil {
		return nil //nolint:nilerr // an invalid job names no suggestion to mark
	}
	q := store.New(tx)
	row, err := q.LockOutcomeSuggestion(ctx, in.SuggestionId)
	if database.IsNoRows(err) || (err == nil && row.Status != suggestReading) {
		return nil
	}
	if err != nil {
		return err
	}
	return q.FinishOutcomeSuggestion(ctx, store.FinishOutcomeSuggestionParams{ID: row.ID, Status: suggestNone})
}

// loadOutcomeModel reads the server's outcome model (an empty, unusable one
// before the first gather).
func loadOutcomeModel(ctx context.Context, q *store.Queries) (OutcomeModel, error) {
	row, err := q.OutcomeModel(ctx)
	if database.IsNoRows(err) {
		return OutcomeModel{}, nil
	}
	if err != nil {
		return OutcomeModel{}, err
	}
	return OutcomeModel{Model: deref(row.Model), Labels: row.Labels, Weights: Unflatten(row.Weights, len(row.Labels)), Bias: row.Bias,
		Examples: int(row.Examples), Active: row.Active}, nil
}
