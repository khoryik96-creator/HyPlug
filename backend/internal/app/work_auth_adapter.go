package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
)

// workAuthFromCV: once a candidate's own CV is read, its nationality and the
// pass it says the candidate holds (both from that same CV's reading)
// suggest a work authorization (candidates module).
type workAuthFromCV struct {
	documents  *documents.Module
	candidates *candidates.Module
}

func (a workAuthFromCV) ReadDone(ctx context.Context, tx pgx.Tx, _, documentID string, profile *api.ParsedProfile) error {
	if profile == nil {
		return nil
	}
	candidateID, source, text, err := a.documents.CVTextOf(ctx, tx, documentID)
	if err != nil || source == "formatted" {
		return err
	}
	nationality := ""
	if v, err := profile.Nationality.Get(); err == nil {
		nationality = v.Value
	}
	var pass *string // the reader's pass (since 1.194.0; none: not theirs), else the CV's text is read for one
	if profile.WorkPass.IsSpecified() {
		found := ""
		if v, err := profile.WorkPass.Get(); err == nil {
			found = v.Value
		}
		pass = &found
	}
	return a.candidates.SuggestWorkAuthFromCV(ctx, tx, candidateID, nationality, text, pass)
}
