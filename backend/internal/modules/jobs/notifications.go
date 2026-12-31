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

// BlindRewriteFinished is an AI blind rewrite of an ad that finished
// (notifications: the blind ad is ready, or why not).
type BlindRewriteFinished struct {
	ID, AdID, JobID, Title, Error string
	Failed                        bool
	Published                     bool   // it put the ad on the careers page, where it still is
	PublishProblem                string // why it did not, though it was to, while that still keeps it off (KeptOff)
	At                            time.Time
}

// BlindRewritesFinishedFor returns the AI blind rewrites the user asked for
// that finished since then, newest first, in the caller's transaction.
func (m *Module) BlindRewritesFinishedFor(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]BlindRewriteFinished, error) {
	rows, err := store.New(tx).BlindRewritesFinishedFor(ctx, store.BlindRewritesFinishedForParams{UserID: userID, Since: since})
	if err != nil {
		return nil, err
	}
	out := make([]BlindRewriteFinished, len(rows))
	for i, r := range rows {
		why := ""
		if r.Error != nil {
			why = *r.Error
		}
		ad := AdDetails{Status: r.AdStatus}
		if r.HasText {
			ad.Description = new(string)
		}
		if r.ClosesOn.Valid {
			ad.ClosesOn = &r.ClosesOn.Time
		}
		out[i] = BlindRewriteFinished{ID: r.ID, AdID: r.AdID, JobID: r.JobOrderID, Title: r.Title, Error: why, Failed: r.Status == "failed",
			Published: r.Published, PublishProblem: KeptOff(r.PublishProblem, r.FinishedAt, ad, r.UpdatedAt, r.JobStatus, m.service.today()), At: r.FinishedAt}
	}
	return out, nil
}

// AdPublished is an ad on the careers page (notifications).
type AdPublished struct {
	ID, JobID, Title string
	Blind            bool
	At               time.Time
}

// AdsPublishedFor returns the ads published since then that the user
// published, or on jobs the user owns, newest first, in the caller's
// transaction.
func (m *Module) AdsPublishedFor(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]AdPublished, error) {
	rows, err := store.New(tx).AdsPublishedFor(ctx, store.AdsPublishedForParams{UserID: userID, Since: since})
	if err != nil {
		return nil, err
	}
	out := make([]AdPublished, len(rows))
	for i, r := range rows {
		out[i] = AdPublished{ID: r.ID, JobID: r.JobOrderID, Title: r.Title, Blind: r.PublishBlind, At: r.PublishedAt}
	}
	return out, nil
}
