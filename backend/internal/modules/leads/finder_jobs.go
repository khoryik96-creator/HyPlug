package leads

// lead_run.search: a Lead finder run, in the Go worker. It reads the CV (its
// pay taken out first: nothing of it is stored or logged), works out the role
// and the titles, and weighs the company's own open leads; the results stay
// with the run until a recruiter saves them. No network call: one
// transaction (an internet search, later, is made before it, outside).

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// finderLooksAt is how many of the company's open leads (the newest) a run weighs.
const finderLooksAt = 5000

func (s *Service) search(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.LeadRunSearchJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	q := store.New(tx)
	run, err := q.GetRun(ctx, payload.RunId)
	if database.IsNoRows(err) {
		return nil // its candidate was deleted
	}
	if err != nil || run.Status != "queued" {
		return err
	}
	var in api.LeadRunInput
	if err := json.Unmarshal(run.Input, &in); err != nil {
		return err
	}
	cv, err := s.cvs.CVForLeads(ctx, tx, run.DocumentID)
	switch {
	case database.IsNoRows(err) || (err == nil && cv.CandidateID != run.CandidateID):
		return failRun(ctx, tx, run.ID, "The CV is no longer there.")
	case err != nil:
		return err
	}
	if why := readableCV(cv); why != "" {
		return failRun(ctx, tx, run.ID, why)
	}
	src := RoleSources{Target: deref(in.TargetRole), CV: redact.WithoutSalary(cv.Text), Context: deref(in.Context), Industry: deref(in.Industry)}
	role, warning := ResolveRole(src)
	ask := FinderAsk{Role: role, Titles: TitleAngles(role, src), Regions: in.Countries, Filters: filtersOf(in.Filters)}
	portals := make([]string, len(in.Portals))
	for i, p := range in.Portals {
		portals[i] = string(p)
	}
	leads, err := q.FinderLeads(ctx, store.FinderLeadsParams{CandidateID: run.CandidateID, RowLimit: finderLooksAt})
	if err != nil {
		return err
	}
	type hit struct {
		id, portal string
		relevance  int
		why        []string
	}
	var hits []hit
	looked, at := 0, time.Now()
	for _, l := range leads {
		portal := FinderPortal(l.Url, l.SourceKind)
		if !slices.Contains(portals, portal) {
			continue
		}
		looked++
		ad := FinderAd{Title: l.Title, Company: l.CompanyName, Location: deref(l.Location), URL: deref(l.Url), Text: l.AdText,
			Direct: l.SourceKind != nil || (l.Url != nil && IsDirectAd(*l.Url)), Posted: l.FirstSeenAt}
		if l.PostedAt != nil {
			ad.Posted, ad.PostedKnown = *l.PostedAt, true
		}
		if relevance, why, keep := Weigh(ad, ask, at); keep {
			hits = append(hits, hit{l.ID, portal, relevance, why})
		}
	}
	// Best first (newest first among equals), a fair share per site.
	slices.SortStableFunc(hits, func(a, b hit) int { return b.relevance - a.relevance })
	depth := DepthStandard
	if in.Depth != nil {
		depth = string(*in.Depth)
	}
	hits = BalancePortals(hits, func(h hit) string { return h.portal }, portals, ResultLimit(depth))
	slices.SortStableFunc(hits, func(a, b hit) int { return b.relevance - a.relevance })
	for i, h := range hits {
		if err := q.InsertMatch(ctx, store.InsertMatchParams{RunID: run.ID, LeadID: h.id, CandidateID: run.CandidateID,
			Rank: int32(i), Relevance: int32(h.relevance), Why: h.why}); err != nil { //nolint:gosec // small numbers
			return err
		}
	}
	if err := q.FinishRun(ctx, store.FinishRunParams{ID: run.ID, Role: orNil(role), Titles: ask.Titles, Warning: orNil(warning),
		Looked: int32(looked), Found: int32(len(hits))}); err != nil { //nolint:gosec // at most finderLooksAt
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "lead_run.finished", EntityType: "lead_run", EntityID: run.ID,
		Changes: map[string]any{"looked": looked, "found": len(hits)}})
}

// searchDied marks a run that ended without finishing as failed, so its user
// can start another.
func searchDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.LeadRunSearchJob
	if err := job.Decode(&payload); err != nil {
		return nil //nolint:nilerr // an unreadable job names no run
	}
	return failRun(ctx, tx, payload.RunId, "The search stopped before it finished. Try again.")
}

func failRun(ctx context.Context, tx pgx.Tx, id, why string) error {
	if err := store.New(tx).FailRun(ctx, store.FailRunParams{ID: id, Error: &why}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "lead_run.failed", EntityType: "lead_run", EntityID: id, Changes: map[string]any{"error": why}})
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func orNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// filtersOf reads a run's filters.
func filtersOf(f *api.LeadFinderFilters) FinderFilters {
	if f == nil {
		return FinderFilters{}
	}
	out := FinderFilters{
		MustHave: SplitList(deref(f.MustHave), 12), Exclude: SplitList(deref(f.Exclude), 20),
		IncludeCompanies: SplitList(deref(f.IncludeCompanies), 10), ExcludeCompanies: SplitList(deref(f.ExcludeCompanies), 20),
	}
	if f.Seniority != nil {
		out.Seniority = string(*f.Seniority)
	}
	if f.WorkSetup != nil {
		out.WorkSetup = string(*f.WorkSetup)
	}
	if f.EmploymentType != nil {
		out.Employment = string(*f.EmploymentType)
	}
	if f.PostedWithinDays != nil {
		out.PostedWithinDays = int(*f.PostedWithinDays)
	}
	return out
}
