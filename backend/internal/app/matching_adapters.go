package app

// Adapters giving the matching module what it needs from other modules.

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type matchingApplications struct{ pipeline *pipeline.Module }

func (a matchingApplications) ForMatching(ctx context.Context, tx pgx.Tx, id string) (matching.Application, error) {
	briefs, err := a.pipeline.Briefs(ctx, tx, []string{id})
	if err != nil {
		return matching.Application{}, err
	}
	b, ok := briefs[id]
	if !ok {
		return matching.Application{}, apperr.NotFound("application")
	}
	return matching.Application{ID: b.ID, CandidateID: b.CandidateID, JobID: b.JobID, Stage: b.Stage}, nil
}

func (a matchingApplications) OpenOnJob(ctx context.Context, tx pgx.Tx, jobID string) ([]matching.Application, error) {
	apps, err := a.pipeline.OpenOnJob(ctx, tx, jobID)
	out := make([]matching.Application, len(apps))
	for i, x := range apps {
		out[i] = matching.Application{ID: x.ID, CandidateID: x.CandidateID, JobID: jobID, Stage: x.Stage}
	}
	return out, err
}

// OpenOfCandidate leaves out those that stand as JobAdder had them: the AI
// would else score each of thousands by itself, as its CV is read.
func (a matchingApplications) OpenOfCandidate(ctx context.Context, tx pgx.Tx, candidateID string) ([]matching.Application, error) {
	apps, err := a.pipeline.OpenOfCandidate(ctx, tx, candidateID)
	out := make([]matching.Application, 0, len(apps))
	for _, x := range apps {
		if !x.AsInJobAdder {
			out = append(out, matching.Application{ID: x.ID, CandidateID: x.CandidateID, JobID: x.JobID, Stage: x.Stage})
		}
	}
	return out, err
}

func (a matchingApplications) CandidatesOnJob(ctx context.Context, tx pgx.Tx, jobID string) ([]string, error) {
	return a.pipeline.CandidatesOnJob(ctx, tx, jobID)
}

type matchingCandidates struct{ candidates *candidates.Module }

func (a matchingCandidates) Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]matching.CandidateBrief, error) {
	briefs, err := a.candidates.Briefs(ctx, tx, ids)
	out := make(map[string]matching.CandidateBrief, len(briefs))
	for id, b := range briefs {
		out[id] = matching.CandidateBrief{Name: b.Name, Title: b.CurrentTitle, UpdatedAt: b.UpdatedAt}
	}
	return out, err
}

// Pool runs the user's advanced search for the AI candidate search: who to
// consider, and what the AI may read of their profile (no name, contact or salary).
func (a matchingCandidates) Pool(ctx context.Context, tx pgx.Tx, p authz.Principal, search api.CandidateSearch, limit int) ([]matching.PoolCandidate, error) {
	f := candidates.FilterOf(search, p)
	f.IncludeSalary = false // the AI never reads a salary
	page, err := a.candidates.SearchIn(ctx, tx, p, f, limit)
	if err != nil {
		return nil, err
	}
	out := make([]matching.PoolCandidate, len(page.Items))
	for i, h := range page.Items {
		out[i] = matching.PoolCandidate{ID: h.ID, Profile: poolProfile(h.Summary)}
	}
	return out, nil
}

func poolProfile(s candidates.Summary) string {
	var parts []string
	add := func(label string, v *string) {
		if v != nil && strings.TrimSpace(*v) != "" {
			parts = append(parts, label+": "+strings.TrimSpace(*v))
		}
	}
	add("Current title", s.CurrentTitle)
	add("Current company", s.CurrentCompany)
	add("Location", s.Location)
	add("Industry", s.Industry)
	add("Work authorization", s.WorkAuthorizationStatus)
	if s.NoticePeriod != nil {
		parts = append(parts, fmt.Sprintf("Notice period: %d %s", s.NoticePeriod.Value, s.NoticePeriod.Unit))
	}
	return strings.Join(parts, "; ")
}

type matchingCVs struct{ documents *documents.Module }

func (a matchingCVs) RankCVsByText(ctx context.Context, tx pgx.Tx, text string, ids []string, limit int) ([]string, error) {
	return a.documents.RankCVsByText(ctx, tx, text, ids, limit)
}

func (a matchingCVs) LatestCVText(ctx context.Context, tx pgx.Tx, candidateID string) (string, error) {
	return a.documents.LatestCVText(ctx, tx, candidateID)
}

func (a matchingCVs) SearchCVs(ctx context.Context, tx pgx.Tx, terms []matching.SearchTerm, exclude []string, limit int) ([]matching.CVHit, error) {
	words := make([]documents.SearchTerm, len(terms))
	for i, t := range terms {
		words[i] = documents.SearchTerm{Text: t.Text, Weight: t.Weight}
	}
	hits, err := a.documents.SearchCVs(ctx, tx, words, exclude, limit)
	out := make([]matching.CVHit, len(hits))
	for i, h := range hits {
		out[i] = matching.CVHit{CandidateID: h.CandidateID, Rank: h.Rank, Snippet: h.Snippet}
	}
	return out, err
}

func (a matchingCVs) WordRanks(ctx context.Context, tx pgx.Tx, terms []matching.SearchTerm, candidateIDs []string) (map[string]float64, error) {
	words := make([]documents.SearchTerm, len(terms))
	for i, t := range terms {
		words[i] = documents.SearchTerm{Text: t.Text, Weight: t.Weight}
	}
	return a.documents.WordRanks(ctx, tx, words, candidateIDs)
}

func (a matchingCVs) LineShares(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (map[string]float64, error) {
	return a.documents.LineShares(ctx, tx, lines, candidateIDs)
}

func (a matchingCVs) LinesSaid(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (map[string]map[int]matching.LineSaid, error) {
	said, err := a.documents.LinesSaid(ctx, tx, lines, candidateIDs)
	out := make(map[string]map[int]matching.LineSaid, len(said))
	for id, of := range said {
		out[id] = make(map[int]matching.LineSaid, len(of))
		for line, s := range of {
			out[id][line] = matching.LineSaid(s)
		}
	}
	return out, err
}

// matchingHooks scores candidates when they are put on a job or a new CV of
// theirs is read (pipeline and documents call them; matching scores).
func matchingHooks(m *Modules) {
	m.Pipeline.WhenAdded(func(ctx context.Context, tx pgx.Tx, tenantID, jobID string, a pipeline.OnJob) error {
		return m.Matching.WhenAdded(ctx, tx, tenantID, matching.Application{ID: a.ID, CandidateID: a.CandidateID, JobID: jobID, Stage: a.Stage})
	})
	m.Documents.WhenTextRead(m.Matching.WhenCVRead)
}

// ForMatching gives only what identifies the candidate, to take it out of
// their CV's text: never their salary.
func (a matchingCandidates) ForMatching(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (matching.Candidate, error) {
	v, err := a.candidates.ViewIn(ctx, tx, p, id)
	if err != nil {
		return matching.Candidate{}, err
	}
	pr := v.Profile
	return matching.Candidate{Name: pr.FirstName + " " + pr.LastName, Email: deref(pr.Email), Phone: deref(pr.Phone),
		AltEmail: deref(pr.AltEmail), AltPhone: deref(pr.AltPhone)}, nil
}

type matchingJobs struct {
	m    *Modules
	zone *time.Location // a call's day is the agency's
}

func (a matchingJobs) ForMatching(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (matching.Job, error) {
	v, err := a.m.Jobs.ViewIn(ctx, tx, p, id)
	if err != nil {
		return matching.Job{}, err
	}
	d := v.Details
	j := matching.Job{
		ID: v.ID, Title: d.Title, CompanyName: v.CompanyName, CompanyID: d.CompanyID, Location: d.Location, WorkType: d.WorkType,
		WorkArrangement: d.WorkArrangement, Description: d.Description,
	} // v.Salary is never passed on
	ad, err := a.m.Jobs.BestAd(ctx, tx, id)
	if err != nil {
		return j, err
	}
	if ad != nil {
		j.AdTitle, j.AdText = &ad.Details.Title, ad.Details.Description // the ad's salary line is left out too
	}
	calls, err := a.brief(ctx, tx, id)
	j.Brief = matching.ReadBrief(j, calls)
	return j, err
}

// matchingClients says when a job's client last turned candidates down: the
// client's jobs (jobs), their client_rejected applications (pipeline).
type matchingClients struct {
	jobs     *jobs.Module
	pipeline *pipeline.Module
}

func (a matchingClients) TurnedDown(ctx context.Context, tx pgx.Tx, companyID string, candidateIDs []string) (map[string]matching.ClientRejection, error) {
	jobIDs, err := a.jobs.IDsOfCompany(ctx, tx, companyID)
	if err != nil || len(jobIDs) == 0 {
		return nil, err
	}
	rows, err := a.pipeline.ClientRejections(ctx, tx, candidateIDs, jobIDs)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.JobID
	}
	titles, err := a.jobs.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := map[string]matching.ClientRejection{}
	for _, r := range rows { // newest first: the first per candidate
		if _, seen := out[r.CandidateID]; !seen {
			out[r.CandidateID] = matching.ClientRejection{JobTitle: titles[r.JobID].Title, At: r.At, Note: r.Note}
		}
	}
	return out, nil
}
