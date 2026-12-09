package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

// leadCVs: Lead finder reads a candidate's CV (documents module).
type leadCVs struct{ documents *documents.Module }

func (a leadCVs) CVForLeads(ctx context.Context, tx pgx.Tx, documentID string) (leads.FinderCV, error) {
	cv, err := a.documents.CVForLeads(ctx, tx, documentID)
	return leads.FinderCV{CandidateID: cv.CandidateID, Source: cv.Source, Status: cv.Status, Text: cv.Text, Binned: cv.Binned}, err
}

// leadCandidates: Lead finder names the candidates its runs and saved
// results are for (candidates module; only those the caller may see).
type leadCandidates struct{ candidates *candidates.Module }

func (a leadCandidates) Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	briefs, err := a.candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(briefs))
	for id, b := range briefs {
		out[id] = b.Name
	}
	return out, nil
}
