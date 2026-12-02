package jobs

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
)

// OwnedBy returns the jobs a recruiter owns (the most recent 1,000), in the
// caller's transaction (notifications: new applicants on them).
func (m *Module) OwnedBy(ctx context.Context, tx pgx.Tx, userID string) ([]string, error) {
	return store.New(tx).JobOrderIDsOwnedBy(ctx, &userID)
}

// MadeFromJD is a job made from a job description file (notifications).
type MadeFromJD struct {
	ID, Title, FileName string
	At                  time.Time
}

// MadeFromJDBy returns the jobs the user made from a job description since
// then (dropped, or an email's attachment), newest first, in the caller's
// transaction (notifications: the job is made).
func (m *Module) MadeFromJDBy(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]MadeFromJD, error) {
	rows, err := store.New(tx).MadeFromJdSince(ctx, store.MadeFromJdSinceParams{UserID: userID, Since: since})
	if err != nil {
		return nil, err
	}
	out := make([]MadeFromJD, len(rows))
	for i, r := range rows {
		out[i] = MadeFromJD{ID: r.ID, Title: r.Title, FileName: r.FileName, At: r.CreatedAt}
	}
	return out, nil
}
