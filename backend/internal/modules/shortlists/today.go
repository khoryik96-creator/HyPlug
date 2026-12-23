package shortlists

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists/internal/store"
)

// QuietLink is a link the client opened and has answered none of.
type QuietLink struct {
	ID, JobID string
	EmailedTo string // the address it was emailed to, "" when it was copied
	OpenedAt  time.Time
	// LastOpenedAt is the client's latest visit (OpenedAt: the first).
	LastOpenedAt time.Time
	Waiting      int // candidates on it
}

// QuietLinksBy returns the open links a user sent that the client first
// opened before then and has answered none of, the longest quiet first (at
// most 50), in the caller's transaction (the dashboard's Today list).
func (m *Module) QuietLinksBy(ctx context.Context, tx pgx.Tx, userID string, openedBefore time.Time) ([]QuietLink, error) {
	rows, err := store.New(tx).QuietLinksBy(ctx, store.QuietLinksByParams{UserID: userID, OpenedBefore: &openedBefore})
	if err != nil {
		return nil, err
	}
	out := make([]QuietLink, len(rows))
	for i, r := range rows {
		out[i] = QuietLink{ID: r.ID, JobID: r.JobID, OpenedAt: r.OpenedAt, LastOpenedAt: r.LastOpenedAt, Waiting: int(r.Waiting)}
		if r.EmailedTo != nil {
			out[i].EmailedTo = *r.EmailedTo
		}
	}
	return out, nil
}

// CVLink is a link a CV is or was on.
type CVLink struct {
	JobID, CreatedBy string
	EmailedTo        string // "" when it was copied
	CreatedAt        time.Time
	OpenedAt         *time.Time // the client's first visit
}

// LinksWithCVs returns the links some CVs are or were on, by the CV's id,
// revoked and expired ones too, the oldest first, in the caller's transaction.
func (m *Module) LinksWithCVs(ctx context.Context, tx pgx.Tx, documentIDs []string) (map[string][]CVLink, error) {
	rows, err := store.New(tx).LinksWithCVs(ctx, documentIDs)
	out := map[string][]CVLink{}
	for _, r := range rows {
		l := CVLink{JobID: r.JobID, CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt, OpenedAt: r.OpenedAt}
		if r.EmailedTo != nil {
			l.EmailedTo = *r.EmailedTo
		}
		out[r.DocumentID] = append(out[r.DocumentID], l)
	}
	return out, err
}

// ReplaceCVOnLinks puts a CV in another's place on every link, in the
// caller's transaction: the same CV, without the contact details it showed.
func (m *Module) ReplaceCVOnLinks(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return store.New(tx).ReplaceCVOnLinks(ctx, store.ReplaceCVOnLinksParams{FromID: fromID, ToID: toID})
}
