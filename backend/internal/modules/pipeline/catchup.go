package pipeline

// What the assistant's Catch me up reads of a candidate's or a job's
// applications (1.189.0), in the caller's transaction: only those the user
// may see (the database's candidate scope).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
)

// BriefsOf returns a candidate's applications (candidateID set) or a job's,
// with names, in the caller's transaction.
func (m *Module) BriefsOf(ctx context.Context, tx pgx.Tx, candidateID, jobID string) ([]Brief, error) {
	q := store.New(tx)
	var (
		rows []store.Application
		err  error
	)
	if candidateID != "" {
		rows, err = q.ListCandidateApplications(ctx, candidateID)
	} else {
		rows, err = q.ListJobApplications(ctx, jobID)
	}
	if err != nil {
		return nil, err
	}
	views, err := m.service.views(ctx, tx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]Brief, len(views))
	for i, v := range views {
		out[i] = Brief{ID: v.ID, Stage: v.Stage, JobID: v.JobID, JobTitle: v.JobTitle, CompanyName: v.CompanyName, CandidateID: v.CandidateID, CandidateName: v.CandidateName,
			CompanyID: v.CompanyID, Version: v.Version, StageChangedAt: v.StageChangedAt, Channel: v.Channel}
	}
	return out, nil
}

// MovesSince returns the stage moves of a candidate's applications
// (candidateID set) or a job's since a moment, newest first (at most
// limit), in the caller's transaction.
func (m *Module) MovesSince(ctx context.Context, tx pgx.Tx, candidateID, jobID string, since time.Time, limit int32) ([]StageMove, error) {
	params := store.StageMovesParams{Since: &since, MaxRows: limit}
	if candidateID != "" {
		params.CandidateID = &candidateID
	} else {
		params.JobID = &jobID
	}
	return m.service.moves(ctx, tx, params)
}
