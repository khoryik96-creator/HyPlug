// Package leads collects companies that are hiring, as business development
// leads: from their public job board feeds (Greenhouse, Lever, Ashby,
// SmartRecruiters), from careers pages with schema.org JobPosting markup
// (robots.txt respected), from ads saved by hand, and from ads the LinkedIn
// companion read on a recruiter's click. HyPlug's server never reads LinkedIn
// or JobStreet. Lead finder finds the leads that suit a candidate, from one of
// their CVs (finder*.go).
//
// Each source is checked when added and then every day by the Go worker:
// each opening becomes a lead, one listed again is updated (and reopened),
// and one no longer listed is marked closed. Fetches go through
// platform/safehttp, so an address cannot reach the server's own network.
//
// Layout (the same in every module):
//
//	leads.go    the module's public API and what it needs from other modules
//	domain.go   the rules, as pure functions on plain values (unit tested)
//	parse.go    reading openings from feeds and careers pages (unit tested)
//	service.go  use cases: one transaction each
//	jobs.go     lead_source.check: fetching a source and updating its leads
//	finder_*.go Lead finder's rules (titles, addresses, filters, relevance, searches; unit tested)
//	finder.go   Lead finder's use cases; finder_jobs.go its lead_run.search job
//	search_*.go internet search: providers, results, settings, Job leads' searches
//	titles_ai.go AI-suggested titles for Lead finder
//	http.go     HTTP handlers: contract types <-> service calls
//	internal/store generated SQL (db/queries/leads.sql); private to this module
package leads

import (
	"context"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/folderfilter"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Companies checks the companies leads are linked to (companies module).
type Companies interface {
	Exists(ctx context.Context, tx pgx.Tx, id string) (bool, error)
	// LinkedinPages: the companies' LinkedIn pages by id (those without one left out).
	LinkedinPages(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	// Categories: the companies' categories by id (those without one left out).
	Categories(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// FinderCV is a CV as Lead finder reads it: whose it is, its kind (source:
// formatted is one the team made), whether it was read (status extracted),
// whether it is in the bin, and its text.
type FinderCV struct {
	CandidateID, Source, Status, Text string
	Binned                            bool
}

// CVs reads candidates' CVs for Lead finder (documents module), in the
// caller's transaction: no rows when the caller may not see the candidate.
type CVs interface {
	CVForLeads(ctx context.Context, tx pgx.Tx, documentID string) (FinderCV, error)
}

// Candidates names candidates (candidates module), in the caller's
// transaction: those the caller may not see are left out.
type Candidates interface {
	Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	// Briefs: their names and current titles (a lead's candidates, 1.171.0).
	Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]PersonBrief, error)
}

// AI is the company's AI provider, if it has one and allowance left this
// month, and the company's AI use, where each run's tokens are recorded
// (aiproviders and aiusage): Lead finder's suggested titles.
type AI interface {
	Allowed(ctx context.Context, tx pgx.Tx, tenantID, feature string) (*api.AiAccess, bool, error)
	RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
}

// Deps is what the module needs from other modules.
type Deps struct {
	Companies  Companies
	CVs        CVs
	Candidates Candidates
	AI         AI
}

// Module is the leads module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module. allowPrivate lets careers pages be on private
// networks (local testing only).
func New(pool *pgxpool.Pool, deps Deps, allowPrivate bool) *Module {
	svc := &Service{pool: pool, companies: deps.Companies, cvs: deps.CVs, candidates: deps.Candidates, ai: deps.AI, allowPrivate: allowPrivate,
		search: SearchConfig{Client: SearchClient{HTTP: &http.Client{}}}}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// SearchWith sets how the internet is searched for job ads: the key secret,
// the time zone the month is counted in, and (tests and local checks only)
// another address for the search APIs. An empty client keeps the default.
func (m *Module) SearchWith(c SearchConfig) {
	if c.Client.HTTP == nil {
		c.Client.HTTP = m.service.search.Client.HTTP
	}
	m.service.search = c
}

// JobHandlers returns the module's handlers for the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindLeadSourceCheck: m.service.check, api.JobKindLeadTitlesSuggested: m.service.titlesSuggested}
}

// OutsideJobHandlers are the module's core jobs that search the internet,
// with no transaction open while they wait on the search provider.
func (m *Module) OutsideJobHandlers() jobqueue.OutsideHandlers {
	return jobqueue.OutsideHandlers{api.JobKindLeadRunSearch: m.service.runFinder, api.JobKindLeadSearchRun: m.service.runLeadSearch, api.JobKindLeadMorningSearch: m.service.runMorning,
		api.JobKindLeadPeopleFind: m.service.findPeople} // one transaction a lead (people.go)
}

// DeadJobHandlers keep a source's daily checks going when one ended without
// running (cancelled after a restore, or stopped for good): each check
// queues the next, so they would stop for good.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindLeadSourceCheck: checkDied, api.JobKindLeadRunSearch: searchDied,
		api.JobKindLeadSearchRun: searchJobDied, api.JobKindLeadMorningSearch: morningDied, api.JobKindLeadTitlesSuggest: titlesDied, api.JobKindLeadTitlesSuggested: titlesDied}
}

// MoveCandidate gives a merged duplicate's Lead finder runs and results to
// the candidate kept, in the caller's transaction: all of them, even those
// the person merging may not see (they would be deleted with the duplicate);
// and the companies they were pitched to, so that they are not again.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	q := store.New(tx)
	if err := q.MoveCandidateLeadFinder(ctx, store.MoveCandidateLeadFinderParams{FromID: fromID, ToID: toID}); err != nil {
		return err
	}
	return q.MoveCandidatePitches(ctx, store.MoveCandidatePitchesParams{FromID: fromID, ToID: toID})
}

// Names returns job leads' names, "Accountant · Maju Bhd" (missing ones are
// left out), in the caller's transaction.
func (m *Module) Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	out := make(map[string]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).LeadNames(ctx, ids)
	for _, r := range rows {
		out[r.ID] = strings.TrimSuffix(r.Title+" · "+r.CompanyName, " · ")
	}
	return out, err
}

// Exist returns which of these job leads exist (for a folder: only leads go
// in), in the caller's transaction.
func (m *Module) Exist(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error) {
	found, err := store.New(tx).LeadIDsIn(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string]bool, len(found))
	for _, id := range found {
		out[id] = true
	}
	return out, nil
}

// UseFolders sets where a folder's leads come from (internal/app): Job leads
// in a folder shows only those (1.167.0).
func (m *Module) UseFolders(f folderfilter.Items) { m.service.folderItems = f }
