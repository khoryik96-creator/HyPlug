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
//	http.go     HTTP handlers: contract types <-> service calls
//	internal/store generated SQL (db/queries/leads.sql); private to this module
package leads

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Companies checks the companies leads are linked to (companies module).
type Companies interface {
	Exists(ctx context.Context, tx pgx.Tx, id string) (bool, error)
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
}

// Deps is what the module needs from other modules.
type Deps struct {
	Companies  Companies
	CVs        CVs
	Candidates Candidates
}

// Module is the leads module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module. allowPrivate lets careers pages be on private
// networks (local testing only).
func New(pool *pgxpool.Pool, deps Deps, allowPrivate bool) *Module {
	svc := &Service{pool: pool, companies: deps.Companies, cvs: deps.CVs, candidates: deps.Candidates, allowPrivate: allowPrivate}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// JobHandlers returns the module's handlers for the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindLeadSourceCheck: m.service.check, api.JobKindLeadRunSearch: m.service.search}
}

// DeadJobHandlers keep a source's daily checks going when one ended without
// running (cancelled after a restore, or stopped for good): each check
// queues the next, so they would stop for good.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindLeadSourceCheck: checkDied, api.JobKindLeadRunSearch: searchDied}
}

// MoveCandidate gives a merged duplicate's Lead finder runs and results to
// the candidate kept, in the caller's transaction.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	q := store.New(tx)
	if err := q.MoveCandidateRuns(ctx, store.MoveCandidateRunsParams{FromID: fromID, ToID: toID}); err != nil {
		return err
	}
	return q.MoveCandidateMatches(ctx, store.MoveCandidateMatchesParams{FromID: fromID, ToID: toID})
}

// Names returns job leads' names, "Accountant · Maju Bhd" (missing ones are
// left out), in the caller's transaction.
func (m *Module) Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	out := make(map[string]string, len(ids))
	q := store.New(tx)
	for _, id := range ids {
		row, err := q.GetLead(ctx, id)
		if database.IsNoRows(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		out[id] = strings.TrimSuffix(row.Title+" · "+row.CompanyName, " · ")
	}
	return out, nil
}
