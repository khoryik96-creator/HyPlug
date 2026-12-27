package app

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/privacy"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// leadCVs: Lead finder reads a candidate's CV (documents module).
type leadCVs struct{ documents *documents.Module }

func (a leadCVs) CVForLeads(ctx context.Context, tx pgx.Tx, documentID string) (leads.FinderCV, error) {
	cv, err := a.documents.CVForLeads(ctx, tx, documentID)
	return leads.FinderCV{CandidateID: cv.CandidateID, Source: cv.Source, Status: cv.Status, Text: cv.Text, Binned: cv.Binned}, err
}

// leadCandidates: Lead finder names the candidates its runs and saved
// results are for (candidates module; only those the caller may see).
type leadCandidates struct {
	candidates *candidates.Module
	privacy    *privacy.Module // nil: nobody withdrew consent
}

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

// Briefs: a lead's candidates as shown, leaving out those who withdrew
// consent since they were found (never suggested), and those the caller may not see.
func (a leadCandidates) Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]leads.PersonBrief, error) {
	briefs, err := a.candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	withdrawn := map[string]bool{}
	if a.privacy != nil {
		if withdrawn, err = a.privacy.WithdrawnAmong(ctx, tx, ids); err != nil {
			return nil, err
		}
	}
	out := make(map[string]leads.PersonBrief, len(briefs))
	for id, b := range briefs {
		if !withdrawn[id] {
			out[id] = leads.PersonBrief{Name: b.Name, Title: b.CurrentTitle}
		}
	}
	return out, nil
}

// leadPeople finds the candidates who fit a lead's ad (matching module, 1.171.0).
type leadPeople struct{ matching *matching.Module }

func (a leadPeople) ForAd(ctx context.Context, tx pgx.Tx, p authz.Principal, ad leads.PeopleAd, limit int) ([]leads.PeopleMatch, bool, error) {
	found, err := a.matching.ForAd(ctx, tx, p, matching.Ad(ad), limit)
	out := make([]leads.PeopleMatch, len(found.Matches))
	for i, m := range found.Matches {
		out[i] = leads.PeopleMatch{CandidateID: m.CandidateID, Why: m.Why, Snippet: m.Snippet, Fits: m.Fits}
	}
	return out, found.Status == api.MeaningOutcomeStatusReading, err
}

// AdsFor: whom one candidate may be pitched to (1.281.0).
func (a leadPeople) AdsFor(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, ads []leads.PeopleAd) (leads.AdsFit, error) {
	of := make([]matching.Ad, len(ads))
	for i, ad := range ads {
		of[i] = matching.Ad(ad)
	}
	fit, err := a.matching.AdsFor(ctx, tx, p, candidateID, of)
	return leads.AdsFit(fit), err
}

// leadJobs gives the morning search (1.179.0) the titles of the newest open jobs, each once,
// and a lead the title of the job made from it (1.188.0).
type leadJobs struct{ jobs *jobs.Module }

func (a leadJobs) Titles(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	briefs, err := a.jobs.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(briefs))
	for id, b := range briefs {
		out[id] = b.Title
	}
	return out, nil
}

func (a leadJobs) OpenTitles(ctx context.Context, tx pgx.Tx, limit int) ([]string, error) {
	open, err := a.jobs.Open(ctx, tx, 50, nil)
	if err != nil {
		return nil, err
	}
	out := []string{}
	seen := map[string]bool{}
	for _, j := range open {
		key := strings.ToLower(strings.Join(strings.Fields(j.Title), " "))
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, strings.Join(strings.Fields(j.Title), " "))
		if len(out) == limit {
			break
		}
	}
	return out, nil
}
