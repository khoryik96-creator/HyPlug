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

// NewCompanies: the companies the user added from Leads (1.172.0).
func (a notificationSources) NewCompanies(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.NewCompany, error) {
	added, err := a.m.Companies.AddedFromLeadsBy(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.NewCompany, len(added))
	for i, c := range added {
		out[i] = notifications.NewCompany{ID: c.ID, Name: c.Name, At: c.At}
	}
	return out, nil
}

// BlindAds: the AI blind rewrites of ads the user asked for that finished.
func (a notificationSources) BlindAds(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.BlindAd, error) {
	done, err := a.m.Jobs.BlindRewritesFinishedFor(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.BlindAd, len(done))
	for i, d := range done {
		out[i] = notifications.BlindAd{ID: d.ID, AdID: d.AdID, JobID: d.JobID, Title: d.Title, Error: d.Error,
			Failed: d.Failed, Published: d.Published, PublishProblem: d.PublishProblem, At: d.At}
	}
	return out, nil
}

// PublishedAds: the ads published that the user published, or on their jobs.
func (a notificationSources) PublishedAds(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.PublishedAd, error) {
	ads, err := a.m.Jobs.AdsPublishedFor(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.PublishedAd, len(ads))
	for i, d := range ads {
		out[i] = notifications.PublishedAd{ID: d.ID, JobID: d.JobID, Title: d.Title, Blind: d.Blind, At: d.At}
	}
	return out, nil
}

// LinkedInFixes: what became of the fixes HyPlug made of LinkedIn's pages by itself.
func (a notificationSources) LinkedInFixes(ctx context.Context, tx pgx.Tx, since time.Time) ([]notifications.LinkedInFix, error) {
	events, err := a.m.Companion.FixEvents(ctx, tx, since)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.LinkedInFix, len(events))
	for i, e := range events {
		out[i] = notifications.LinkedInFix{ID: e.ID, Read: e.Read, Outcome: e.Outcome, Note: e.Note, At: e.At}
	}
	return out, nil
}
