package offers

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/offers/internal/store"
)

// Lapsing is an open offer whose day to answer by is soon.
type Lapsing struct {
	ID, ApplicationID string
	ExpiresOn         time.Time // a day (midnight UTC)
	MadeAt            time.Time
	SentAt            *time.Time // marked as sent (nil: never)
	// By is who made it, asked for its approval or sent it as its approver
	// (who sent an approved offer is not kept).
	By []string
}

// LapsingBetween returns the offers still open, sent or not, to be answered
// by a day from from to to (days, midnight UTC), the soonest first (at most
// 200), in the caller's transaction (the dashboard's Today list). Whether the
// candidate or the job is still open is the caller's to check.
func (m *Module) LapsingBetween(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Lapsing, error) {
	rows, err := store.New(tx).LapsingOffers(ctx, store.LapsingOffersParams{FromDay: from, ToDay: to})
	if err != nil {
		return nil, err
	}
	out := make([]Lapsing, len(rows))
	for i, r := range rows {
		out[i] = Lapsing{ID: r.ID, ApplicationID: r.ApplicationID, ExpiresOn: r.ExpiresOn, MadeAt: r.CreatedAt, SentAt: r.SentAt, By: r.People}
	}
	return out, nil
}
