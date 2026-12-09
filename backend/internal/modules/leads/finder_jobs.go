package leads

// lead_run.search: a Lead finder run, in the Go worker, with no transaction
// open while it searches the internet. It marks the run running, reads the
// CV (its pay taken out first: nothing of it is stored or logged), works out
// the role and the titles, searches the internet through the company's
// provider (when it has one: search_web.go), then, in one transaction, weighs
// the company's own open leads and keeps what both found; the results stay
// with the run until a recruiter saves them.

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// finderLooksAt is how many of the company's open leads (the newest) a run weighs.
const finderLooksAt = 5000

// finderPlan is what a run looks for, worked out before it searches.
type finderPlan struct {
	run     store.LeadRun
	in      api.LeadRunInput
	role    string
	warning string
	ask     FinderAsk
	portals []string
	depth   string
	acc     searchAccess
	web     bool   // the company searches the internet
	note    string // why the internet was not searched ("" when it was, or is off)
}

// runTitles are the titles a run looks for: the role, those picked (e.g.
// the AI's), then the role's own (at most 40).
func runTitles(role string, picked []string, src RoleSources) []string {
	out := []string{}
	for _, t := range slices.Concat([]string{role}, picked, TitleAngles(role, src)) {
		if t = squeeze(t); t != "" && !containsFold(out, t) {
			out = append(out, t)
		}
	}
	return out[:min(len(out), 40)]
}

// restoreHoldsSearch is why a run searched only the company's own leads.
const restoreHoldsSearch = "The internet was not searched: the server was restored, and its held jobs wait for an owner in Settings › System."

// errRunNotToGoOn: the run is finished, failed or gone; nothing to do.
var errRunNotToGoOn = errors.New("the run is not to go on")

// planRun starts a run (running) and works out what it looks for;
// errRunNotToGoOn when the run is not to go on (finished, gone, or failed here).
func (s *Service) planRun(ctx context.Context, tx pgx.Tx, tenantID, runID string) (*finderPlan, error) {
	q := store.New(tx)
	run, err := q.StartRun(ctx, runID)
	if database.IsNoRows(err) {
		return nil, errRunNotToGoOn // finished, failed, or its candidate was deleted
	}
	if err != nil {
		return nil, err
	}
	var in api.LeadRunInput
	if err := json.Unmarshal(run.Input, &in); err != nil {
		return nil, err
	}
	cv, err := s.cvs.CVForLeads(ctx, tx, run.DocumentID)
	switch {
	case database.IsNoRows(err) || (err == nil && cv.CandidateID != run.CandidateID):
		return nil, failRun(ctx, tx, run.ID, "The CV is no longer there.")
	case err != nil:
		return nil, err
	}
	if why := readableCV(cv); why != "" {
		return nil, failRun(ctx, tx, run.ID, why)
	}
	src := RoleSources{Target: deref(in.TargetRole), CV: redact.WithoutSalary(cv.Text), Context: deref(in.Context), Industry: deref(in.Industry)}
	role, warning := ResolveRole(src)
	var picked []string
	if in.Titles != nil {
		picked = *in.Titles
	}
	plan := &finderPlan{run: run, in: in, role: role, warning: warning, depth: DepthStandard,
		ask: FinderAsk{Role: role, Titles: runTitles(role, picked, src), Regions: in.Countries, Filters: filtersOf(in.Filters)}}
	for _, p := range in.Portals {
		plan.portals = append(plan.portals, string(p))
	}
	if in.Depth != nil {
		plan.depth = string(*in.Depth)
	}
	plan.acc, plan.web, err = s.searchAccessIn(ctx, tx, tenantID)
	if ae, ok := apperr.As(err); ok {
		plan.note, err = ae.Message, nil
	}
	if plan.web && err == nil {
		// Not held after a restore (its own leads are local), so it searches
		// nothing outside until the held jobs are settled.
		held, herr := jobqueue.HoldingAfterRestore(ctx, tx)
		if herr != nil {
			return nil, herr
		}
		if held {
			plan.web, plan.note = false, restoreHoldsSearch
		}
	}
	if err := q.ClearRunResults(ctx, run.ID); err != nil {
		return nil, err
	}
	return plan, err
}

// runFinder handles lead_run.search (outside any transaction).
func (s *Service) runFinder(ctx context.Context, job jobqueue.Job) error {
	var payload api.LeadRunSearchJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	p := authz.System(job.TenantID)
	var plan *finderPlan
	if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		plan, err = s.planRun(ctx, tx, job.TenantID, payload.RunId)
		return err
	}); errors.Is(err, errRunNotToGoOn) {
		return nil
	} else if err != nil || plan == nil { // nil: failed here (failRun)
		return err
	}
	var got webOutcome
	if plan.web {
		queries := WebQueries(plan.portals, plan.ask.Titles, plan.ask.Regions, plan.role, plan.ask.Filters, QueryBudget(plan.depth, len(plan.portals)))
		got = s.webSearch(ctx, p, plan.acc, queries, perQuery(plan.depth), min(len(plan.portals), len(queries)), ResultLimit(plan.depth))
	} else if plan.note != "" {
		got.warnings = []string{plan.note}
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error { return s.finishFinder(ctx, tx, plan, got) })
	if errors.Is(err, errRunNotToGoOn) {
		return nil // it failed meanwhile: what was found is not kept on it
	}
	return err
}

// finishFinder weighs the company's own open leads, keeps the internet's
// results (those not among them) and ends the run.
func (s *Service) finishFinder(ctx context.Context, tx pgx.Tx, plan *finderPlan, got webOutcome) error {
	q := store.New(tx)
	run, ask, portals := plan.run, plan.ask, plan.portals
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
	limit := ResultLimit(plan.depth)
	hits = BalancePortals(hits, func(h hit) string { return h.portal }, portals, limit)
	slices.SortStableFunc(hits, func(a, b hit) int { return b.relevance - a.relevance })
	own := map[string]bool{}
	for i, h := range hits {
		own[h.id] = true
		if err := q.InsertMatch(ctx, store.InsertMatchParams{RunID: run.ID, LeadID: h.id, CandidateID: run.CandidateID,
			Rank: int32(i), Relevance: int32(h.relevance), Why: h.why}); err != nil { //nolint:gosec // small numbers
			return err
		}
	}
	found := KeepWebHits(got.hits, portals, ask.Titles, ask.Regions, func(ad FinderAd) (int, []string, bool) { return Weigh(ad, ask, at) }, at)
	found = BalancePortals(found, func(f WebFound) string { return f.Portal }, portals, limit)
	slices.SortStableFunc(found, func(a, b WebFound) int { return b.Relevance - a.Relevance })
	web, err := keepWebResults(ctx, q, &run.ID, nil, found, own, limit)
	if err != nil {
		return err
	}
	var provider *string
	if plan.web && got.calls > 0 {
		provider = &plan.acc.provider
	}
	warnings := got.warnings
	if warnings == nil {
		warnings = []string{}
	}
	n, err := q.FinishRun(ctx, store.FinishRunParams{ID: run.ID, Role: orNil(plan.role), Titles: ask.Titles, Warning: orNil(plan.warning),
		Looked: int32(looked), Found: int32(len(hits) + web), Provider: provider, SearchCalls: int32(got.calls), Warnings: warnings}) //nolint:gosec // small numbers
	if err != nil {
		return err
	}
	if n == 0 {
		return errRunNotToGoOn // it failed meanwhile: the results just kept are rolled back
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "lead_run.finished", EntityType: "lead_run", EntityID: run.ID,
		Changes: map[string]any{"looked": looked, "found": len(hits) + web, "searches": got.calls}})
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
