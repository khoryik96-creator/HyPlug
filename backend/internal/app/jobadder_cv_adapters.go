package app

// The archive's CV check (1.206.0) reads JobAdder's résumés with the
// documents module's CV reader, and takes from a reading what a CV's
// reading gives a candidate (cvFromParsed: the name, contact details, the
// current job as the CV review shows it, the location).

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

type jobadderCVReader struct{ d *documents.Module }

func (r jobadderCVReader) CleanText(text string) string { return documents.CleanExtractedText(text) }

func (r jobadderCVReader) ReadingOf(ctx context.Context, tx pgx.Tx, tenantID, text, fileName string, kept []api.AiAnswer, ask bool) (api.DocumentParseCvJob, error) {
	return r.d.ReadingOf(ctx, tx, tenantID, text, fileName, kept, ask)
}

func (r jobadderCVReader) Grounded(ctx context.Context, tx pgx.Tx, text, fileName string, profile api.ParsedProfile) (api.ParsedProfile, error) {
	return r.d.Grounded(ctx, tx, text, fileName, profile)
}

func (r jobadderCVReader) ReadingAI(ctx context.Context, tx pgx.Tx, tenantID, sourceID, runKey string, who *string, tokens int64) error {
	return r.d.ReadingAI(ctx, tx, tenantID, sourceID, runKey, who, tokens)
}

func (r jobadderCVReader) NameCorrected(ctx context.Context, tx pgx.Tx, documentID, candidateID, reader, actorID string) error {
	return r.d.NameCorrected(ctx, tx, documentID, candidateID, reader, actorID)
}

// Values are what a reading gives a candidate, as a CV read for them does.
func (r jobadderCVReader) Values(p api.ParsedProfile) jobadder.CVValues {
	cv := cvFromParsed(p)
	out := jobadder.CVValues{FullName: value(p.FullName), Email: cv.Profile.Email, Phone: cv.Profile.Phone,
		Title: cv.Profile.CurrentTitle, Employer: cv.Profile.CurrentCompany, Location: cv.Profile.Location}
	for _, j := range cv.History.Work {
		if j.StartDate != nil && *j.StartDate > out.LatestStart {
			out.LatestStart = *j.StartDate
		}
	}
	return out
}
