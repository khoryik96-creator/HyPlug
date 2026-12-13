package interviews

// What the dashboard's Today list reads (1.191.0): interviews a user owes
// feedback for, and those that took place with no feedback from anyone.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/interviews/internal/store"
)

// Held is an interview that has taken place.
type Held struct {
	ID, ApplicationID, Title string
	StartsAt, EndsAt         time.Time
}

// FeedbackDueBy returns the interviews that took place where the user is
// on the panel and has not given feedback, the latest first (at most 100),
// in the caller's transaction.
func (m *Module) FeedbackDueBy(ctx context.Context, tx pgx.Tx, userID string) ([]Held, error) {
	rows, err := store.New(tx).FeedbackDue(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]Held, len(rows))
	for i, r := range rows {
		out[i] = Held{ID: r.ID, ApplicationID: r.ApplicationID, Title: r.Title, StartsAt: r.StartsAt, EndsAt: r.EndsAt}
	}
	return out, nil
}

// QuietFor returns the interviews the user interviews on or arranged that
// ended in [after, before) with no feedback from anyone and no later
// interview on the application, the longest ago first (at most 50), in the
// caller's transaction.
func (m *Module) QuietFor(ctx context.Context, tx pgx.Tx, userID string, after, before time.Time) ([]Held, error) {
	rows, err := store.New(tx).QuietInterviews(ctx, store.QuietInterviewsParams{UserID: userID, EndedAfter: after, EndedBefore: before})
	if err != nil {
		return nil, err
	}
	out := make([]Held, len(rows))
	for i, r := range rows {
		out[i] = Held{ID: r.ID, ApplicationID: r.ApplicationID, Title: r.Title, StartsAt: r.StartsAt, EndsAt: r.EndsAt}
	}
	return out, nil
}

// LastArranged returns when an interview (not cancelled) was last arranged
// on each of some applications; those with none are left out.
func (m *Module) LastArranged(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]time.Time, error) {
	out := map[string]time.Time{}
	if len(applicationIDs) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).LastArranged(ctx, applicationIDs)
	for _, r := range rows {
		out[r.ApplicationID] = r.ArrangedAt
	}
	return out, err
}
