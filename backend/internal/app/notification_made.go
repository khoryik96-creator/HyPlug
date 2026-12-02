package app

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notifications"
)

// NewProfiles: the CVs the user imported (any way) that made, or were added
// to, a profile, with the candidate's name (one since deleted, or one the
// user may not see, is left out).
func (a notificationSources) NewProfiles(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.NewProfile, error) {
	read, err := a.m.Intake.ReadBy(ctx, tx, userID, since)
	if err != nil || len(read) == 0 {
		return nil, err
	}
	ids := make([]string, len(read))
	for i, r := range read {
		ids[i] = r.CandidateID
	}
	names, err := a.m.Candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.NewProfile, 0, len(read))
	for _, r := range read {
		if b, ok := names[r.CandidateID]; ok {
			out = append(out, notifications.NewProfile{ID: r.ID, CandidateID: r.CandidateID, CandidateName: b.Name, FileName: r.FileName, Added: r.Added, At: r.At})
		}
	}
	return out, nil
}

// NewJobs: the jobs the user made from a job description.
func (a notificationSources) NewJobs(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.NewJob, error) {
	made, err := a.m.Jobs.MadeFromJDBy(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.NewJob, len(made))
	for i, j := range made {
		out[i] = notifications.NewJob{ID: j.ID, Title: j.Title, FileName: j.FileName, At: j.At}
	}
	return out, nil
}
