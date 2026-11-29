package scheduling

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/scheduling/internal/store"
)

// Exported is a booking link as it goes into a copy of a candidate's data:
// what was asked, when it is, and the phone or email they gave on it.
type Exported struct {
	Title, Status          string
	StartsAt               *time.Time
	GivenPhone, GivenEmail *string
	CreatedAt              time.Time
}

// ForExport returns a candidate's booking links, newest first, in the
// caller's transaction.
func (m *Module) ForExport(ctx context.Context, tx pgx.Tx, candidateID string) ([]Exported, error) {
	rows, err := store.New(tx).CandidateBookingLinksForExport(ctx, candidateID)
	out := make([]Exported, len(rows))
	now := m.service.now()
	for i, r := range rows {
		out[i] = Exported{Title: r.Title, Status: Status(r.Status, r.ExpiresAt, now), StartsAt: r.StartsAt,
			GivenPhone: r.GivenPhone, GivenEmail: r.GivenEmail, CreatedAt: r.CreatedAt}
	}
	return out, err
}
