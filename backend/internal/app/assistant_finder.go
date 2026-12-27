package app

// Bola finds candidates for a job (1.217.0): when a question asks to find
// candidates and names one of the open jobs by its title, the job's possible
// candidates as its page shows them (matching module), in the caller's
// transaction, as the user may see them.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// finderJobs is how many open jobs a question's job is looked for among.
const finderJobs = 300

type assistantFinder struct{ m *Modules }

func (a assistantFinder) Find(ctx context.Context, tx pgx.Tx, p authz.Principal, question, onScreen string) (assistant.Found, error) {
	asks, outright := assistant.AsksToFind(question)
	if !asks {
		return assistant.Found{}, nil
	}
	f := assistant.Found{Asked: true}
	if !p.Can(api.PermissionJobsRead) || !p.Can(api.PermissionCandidatesRead) || !p.Can(api.PermissionDocumentsRead) || !p.Can(api.PermissionPipelineRead) {
		f.NotRead = true
		return f, nil
	}
	refs, err := openJobRefs(ctx, tx, a.m)
	if err != nil {
		return f, err
	}
	// A job's title first, then the job open on screen, and only then a
	// client's only open job ("find more for the Northwind job", 1.241.0):
	// naming a client never takes the place of the job open.
	f.JobID = assistant.JobTitled(question, refs)
	if f.JobID == "" && slices.ContainsFunc(refs, func(r assistant.OpenJobRef) bool { return r.ID == onScreen }) {
		f.JobID = onScreen // "find candidates for this job" with the job open (1.224.0)
	}
	if f.JobID == "" && onScreen != "" { // on hold, or older than the newest open ones (1.225.0: a job dropped on Bola)
		if f.JobID, f.JobTitle, f.Company, err = a.onScreenJob(ctx, tx, p, onScreen); err != nil {
			return f, err
		}
	}
	if f.JobID == "" {
		f.JobID = assistant.ClientsOnlyJob(question, refs)
	}
	for _, r := range refs {
		if r.ID == f.JobID && f.JobTitle == "" {
			f.JobTitle, f.Company = r.Title, r.Company
		}
	}
	if f.JobID == "" {
		f.Asked = outright // "is Candidate 2 a good fit?" names no job and asks no search
		return f, nil
	}
	possible, err := a.m.Matching.PossibleIn(ctx, tx, p, f.JobID)
	if err != nil {
		return f, err
	}
	f.NeedsText = possible.NeedsText
	f.MeaningReading = possible.Meaning != nil && possible.Meaning.Status == api.MeaningOutcomeStatusReading
	f.Names = map[string]string{}
	for _, s := range possible.Items {
		f.Candidates = append(f.Candidates, foundCandidate(s))
		f.Names[s.CandidateID] = s.Name
	}
	for _, s := range possible.Again {
		f.Again = append(f.Again, foundCandidate(s))
		f.Names[s.CandidateID] = s.Name
	}
	return f, nil
}

// foundCandidate is a possible candidate as Bola writes them out: where they
// work is left out.
func foundCandidate(s matching.Suggestion) assistant.FoundCandidate {
	c := assistant.FoundCandidate{ID: s.CandidateID, ByWords: s.ByWords}
	if s.Title != nil {
		c.Title = *s.Title
	}
	if w := s.Why; w != nil {
		c.Strength, c.Words = string(w.Strength), w.Words
		c.MatchedTitle, c.TitleWhen, c.Level = deref(w.Title), deref(w.TitleWhen), deref(w.Level)
	}
	if sc := s.Scope; sc != nil {
		fit := sc.Fit
		c.Fit, c.Verdict, c.Reasons, c.Gaps = &fit, sc.Verdict, sc.Reasons, sc.Gaps
	}
	if t := s.TurnedDown; t != nil {
		at := t.At
		c.TurnedDown = &at
	}
	if a := s.Again; a != nil {
		c.Again = &assistant.AgainFound{Since: a.Since, Looking: a.Looking, LastContact: a.LastContact}
	}
	return c
}

// onScreenJob is the job open on screen when the user may see it and it is
// open or on hold ("": not one to find candidates for).
func (a assistantFinder) onScreenJob(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (jobID, title, company string, err error) {
	j, err := assistantJobs{a.m.Jobs}.ForAssistant(ctx, tx, p, id)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
		return "", "", "", nil // removed, or one they may not see
	}
	if err != nil || (j.Status != "open" && j.Status != "on_hold") {
		return "", "", "", err
	}
	return j.ID, j.Title, j.CompanyName, nil
}

// openJobRefs are the open jobs a question may name (the newest finderJobs),
// each with its client's name.
func openJobRefs(ctx context.Context, tx pgx.Tx, m *Modules) ([]assistant.OpenJobRef, error) {
	open, err := m.Jobs.Open(ctx, tx, finderJobs, nil)
	if err != nil {
		return nil, err
	}
	companyIDs := make([]string, len(open))
	for i, j := range open {
		companyIDs[i] = j.CompanyID
	}
	companies, err := m.Companies.Names(ctx, tx, companyIDs)
	if err != nil {
		return nil, err
	}
	refs := make([]assistant.OpenJobRef, len(open))
	for i, j := range open {
		refs[i] = assistant.OpenJobRef{ID: j.ID, Title: j.Title, Company: companies[j.CompanyID]}
	}
	return refs, nil
}
