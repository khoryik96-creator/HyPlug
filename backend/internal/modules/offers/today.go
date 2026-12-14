package offers

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/offers/internal/store"
)

// Lapsing is an offer sent to a candidate that lapses soon.
type Lapsing struct {
	ID, ApplicationID string
	ExpiresOn         time.Time // a day (midnight UTC)
	SentAt            *time.Time
	// By is who made it, asked for its approval or sent it as its approver
	// (who sent an approved offer is not kept).
	By []string
}

// LapsingBetween returns the offers sent (not yet answered) that lapse on
// a day from from to to (days, midnight UTC), the soonest first (at most
// 50), in the caller's transaction (the dashboard's Today list).
func (m *Module) LapsingBetween(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Lapsing, error) {
	rows, err := store.New(tx).LapsingOffers(ctx, store.LapsingOffersParams{FromDay: from, ToDay: to})
	if err != nil {
		return nil, err
	}
	out := make([]Lapsing, len(rows))
	for i, r := range rows {
		out[i] = Lapsing{ID: r.ID, ApplicationID: r.ApplicationID, ExpiresOn: r.ExpiresOn, SentAt: r.SentAt, By: r.People}
	}
	return out, nil
}
