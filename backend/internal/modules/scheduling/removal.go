package scheduling

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/scheduling/internal/store"
)

// OpenBookingsOn reports which applications have a booking link still to be
// used (open, or booked for a time to come): they are not taken off their
// job, so a meeting is never left without one.
func (m *Module) OpenBookingsOn(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error) {
	rows, err := store.New(tx).ApplicationsWithOpenBookings(ctx, ids)
	out := make(map[string]bool, len(rows))
	for _, id := range rows {
		out[id] = true
	}
	return out, err
}

// ForgetApplications is told, in the transaction taking them off their job,
// which applications go: their booking links stay with the candidate.
func (m *Module) ForgetApplications(ctx context.Context, tx pgx.Tx, ids []string) error {
	return store.New(tx).ForgetBookingApplications(ctx, ids)
}
