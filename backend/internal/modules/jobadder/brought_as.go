package jobadder

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// BroughtAs is a candidate's person in the archive, and when they were
// brought into HyPlug (made or joined).
type BroughtAs struct {
	PersonID string
	At       time.Time
}

// InArchive returns who these candidates are in the archive (those never
// brought in from it: left out), in the caller's transaction (who is worth a
// call again for a job, 1.278.0).
func (m *Module) InArchive(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string][]BroughtAs, error) {
	rows, err := store.New(tx).ArchivePeopleOfCandidates(ctx, candidateIDs)
	out := make(map[string][]BroughtAs, len(rows))
	for _, r := range rows {
		out[r.CandidateID] = append(out[r.CandidateID], BroughtAs{PersonID: r.ID, At: r.BroughtAt})
	}
	return out, err
}
