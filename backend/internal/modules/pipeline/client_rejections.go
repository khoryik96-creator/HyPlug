package pipeline

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
)

// ClientRejection is a candidate a client turned down for one of its jobs.
type ClientRejection struct {
	CandidateID, JobID string
	At                 time.Time
	Note               *string // the reason's note, if any
}

// ClientRejections returns these candidates' rejections by the client on
// these jobs (one client's jobs), newest first.
func (m *Module) ClientRejections(ctx context.Context, tx pgx.Tx, candidateIDs, jobIDs []string) ([]ClientRejection, error) {
	if len(candidateIDs) == 0 || len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).ClientRejections(ctx, store.ClientRejectionsParams{CandidateIds: candidateIDs, JobIds: jobIDs})
	out := make([]ClientRejection, len(rows))
	for i, r := range rows {
		out[i] = ClientRejection{CandidateID: r.CandidateID, JobID: r.JobOrderID, At: r.StageChangedAt, Note: r.ReasonNote}
	}
	return out, err
}
