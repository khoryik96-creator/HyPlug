package intake

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/intake/internal/store"
)

// ReadCV is a CV the user imported (any way) whose reading made a profile,
// or was added to the candidate it belongs to (Added).
type ReadCV struct {
	ID, CandidateID, FileName string
	Added                     bool
	At                        time.Time
}

// ReadBy returns the user's CVs read since then that became, or were added
// to, a profile, newest first, in the caller's transaction (notifications).
func (m *Module) ReadBy(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]ReadCV, error) {
	rows, err := store.New(tx).ReadSinceBy(ctx, store.ReadSinceByParams{UserID: userID, Since: since})
	if err != nil {
		return nil, err
	}
	out := make([]ReadCV, 0, len(rows))
	for _, r := range rows {
		if r.CandidateID != nil {
			out = append(out, ReadCV{ID: r.ID, CandidateID: *r.CandidateID, FileName: r.FileName, Added: r.Status == "added", At: r.UpdatedAt})
		}
	}
	return out, nil
}
