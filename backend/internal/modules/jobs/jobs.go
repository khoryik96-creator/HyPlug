// Package jobs manages job orders (agency) or requisitions (in-house): what
// is being hired for, at which company, and its salary budget, which only
// permitted roles can see (enforced by the database too).
//
// Layout (the same in every module):
//
//	jobs.go         the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	service.go      use cases: one transaction each, rules + storage + audit + visibility
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/jobs.sql); private to this module
//
// The table is job_order, because "job" is the background job queue.
package jobs

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Companies is what this module needs from the companies module.
type Companies interface {
	Exists(ctx context.Context, tx pgx.Tx, companyID string) (bool, error)
	Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	Website(ctx context.Context, tx pgx.Tx, companyID string) (string, error)
	// WordHits: "n:companyId" for each word n of a search found in a company's name.
	WordHits(ctx context.Context, tx pgx.Tx, query string) ([]string, error)
	// Touch notes that someone did something with the company (a job opened or changed).
	Touch(ctx context.Context, tx pgx.Tx, companyID string) error
}

// ContactInfo is what a job shows of its hiring contact.
type ContactInfo struct {
	Name      string
	CompanyID string
}

// Contacts is what this module needs from the contacts module (adapted in
// internal/app, so the modules stay independent).
type Contacts interface {
	Info(ctx context.Context, tx pgx.Tx, ids []string) (map[string]ContactInfo, error)
	// Touch notes that someone did something with the contact (the job's hiring contact).
	Touch(ctx context.Context, tx pgx.Tx, contactID string) error
}

// Users is what this module needs from the identity module: owners' names,
// and whether someone is an active user (to own jobs).
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	ActiveUsers(ctx context.Context, tx pgx.Tx, ids []string) (map[string][]api.Permission, error)
}

// Module is the jobs module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, companies Companies, contacts Contacts, users Users, rules FieldRules, files *blob.Store, maxUploadBytes int64) *Module {
	svc := &Service{pool: pool, companies: companies, contacts: contacts, users: users, rules: rules, files: files}
	return &Module{service: svc, HTTP: &HTTP{svc: svc, maxUploadBytes: maxUploadBytes}}
}

// UsePublicURL gives the module this HyPlug's address, for the private links
// to a JD it makes (shared_files.go).
func (m *Module) UsePublicURL(url string) { m.service.publicURL = url }

// UseAI gives the module the company's AI (blind ad rewrites), once the
// modules it is built from exist.
func (m *Module) UseAI(ai AI) { m.service.ai = ai }

// JobHandlers returns the handlers for this module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindJobJdRead: m.service.saveJDRead, api.JobKindJdBlinded: m.service.saveBlindRewrite, api.JobKindJdPdfRendered: m.service.saveJDPdf}
}

// Exists reports whether a job exists in tx's tenant.
func (m *Module) Exists(ctx context.Context, tx pgx.Tx, jobID string) (bool, error) {
	return m.service.Exists(ctx, tx, jobID)
}

// ViewIn returns a job as the user may see it (salary only with permission),
// in the caller's transaction, for other modules (e.g. the AI assistant).
func (m *Module) ViewIn(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (View, error) {
	row, err := getRow(ctx, store.New(tx), id)
	if err != nil {
		return View{}, err
	}
	return m.service.view(ctx, tx, p, fromRow(row))
}

// AdText is the text of the job's newest ad (title and description, as
// written for the original ad; "" when it has none), for other modules
// (e.g. interview prep).
func (m *Module) AdText(ctx context.Context, tx pgx.Tx, jobID string) (string, error) {
	ads, err := store.New(tx).ListJobAds(ctx, jobID)
	if err != nil || len(ads) == 0 {
		return "", err
	}
	return RewriteSource(adFromRow(ads[0]).Details), nil
}

// Brief is what other modules need to show a job.
type Brief struct {
	Title     string
	CompanyID string
	ContactID *string // the hiring contact
	WorkType  *string // full_time, contract, ...
	OwnerID   *string // the recruiter it belongs to
	CreatedAt time.Time
	Status    string // open, on_hold, filled or closed
}

// Briefs returns title and company of the given jobs (missing ones are left
// out), for other modules (e.g. a candidate's applications).
func (m *Module) Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Brief, error) {
	return m.service.Briefs(ctx, tx, ids)
}

// IDsOfCompany returns a company's jobs, open or closed, in the caller's
// transaction (e.g. to add up what the company was billed).
func (m *Module) IDsOfCompany(ctx context.Context, tx pgx.Tx, companyID string) ([]string, error) {
	return store.New(tx).JobOrderIDsOfCompany(ctx, companyID)
}

// OpenJob is an open job, for other modules (e.g. the dashboard).
type OpenJob struct {
	ID, Title, CompanyID string
	CreatedAt            time.Time
}

// Open returns the newest open jobs, at most limit; with owners, only theirs.
func (m *Module) Open(ctx context.Context, tx pgx.Tx, limit int, owners []string) ([]OpenJob, error) {
	return m.service.Open(ctx, tx, limit, owners)
}

// IDsOwnedBy returns the ids of the jobs some people own, open or not.
func (m *Module) IDsOwnedBy(ctx context.Context, tx pgx.Tx, owners []string) ([]string, error) {
	return store.New(tx).JobIDsOwnedBy(ctx, owners)
}

// HistoryJob is a job of any status, for what the agency did for a client.
type HistoryJob struct {
	ID, Title, CompanyID, Status string // open, on_hold, filled or closed
	Openings                     int
	CreatedAt                    time.Time
}

// History returns the newest jobs of any status, at most limit, in the
// caller's transaction (Bola's client history).
func (m *Module) History(ctx context.Context, tx pgx.Tx, limit int) ([]HistoryJob, error) {
	rows, err := store.New(tx).JobHistory(ctx, int32(limit)) //nolint:gosec // small constant
	out := make([]HistoryJob, len(rows))
	for i, r := range rows {
		out[i] = HistoryJob{ID: r.ID, Title: r.Title, CompanyID: r.CompanyID, Status: r.Status, Openings: int(r.Openings), CreatedAt: r.CreatedAt}
	}
	return out, err
}

// WatchedJob is an open or on-hold job and its owner ("" when none).
type WatchedJob struct{ ID, OwnerID, Status string }

// Watched returns the open and on-hold jobs some people own (all: owners
// empty), the most recently changed first, at most limit, in the caller's
// transaction (Bola watches their possible candidates, 1.218.0).
func (m *Module) Watched(ctx context.Context, tx pgx.Tx, limit int, owners []string) ([]WatchedJob, error) {
	if owners == nil {
		owners = []string{}
	}
	rows, err := store.New(tx).WatchedJobOrders(ctx, store.WatchedJobOrdersParams{OwnerIds: owners, RowLimit: int32(limit)}) //nolint:gosec // small constant
	out := make([]WatchedJob, len(rows))
	for i, r := range rows {
		out[i] = WatchedJob{ID: r.ID, Status: r.Status}
		if r.OwnerID != nil {
			out[i].OwnerID = *r.OwnerID
		}
	}
	return out, err
}

// WatchedTenants returns the companies with an open or on-hold job (ids
// only, as no one is signed in): the worker's upkeep queues their checks.
func (m *Module) WatchedTenants(ctx context.Context) ([]string, error) {
	return store.New(m.service.pool).WatchedTenants(ctx)
}

// OpenOfCompanies returns the jobs some companies have open or on hold, by
// company, the most recently changed first, in the caller's transaction.
func (m *Module) OpenOfCompanies(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string][]OpenJob, error) {
	rows, err := store.New(tx).OpenJobsOfCompanies(ctx, companyIDs)
	out := map[string][]OpenJob{}
	for _, r := range rows {
		out[r.CompanyID] = append(out[r.CompanyID], OpenJob{ID: r.ID, Title: r.Title, CompanyID: r.CompanyID})
	}
	return out, err
}

// OfCompanies returns every job of some companies, by id with its company,
// in the caller's transaction.
func (m *Module) OfCompanies(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string]string, error) {
	rows, err := store.New(tx).JobOrderIDsOfCompanies(ctx, companyIDs)
	out := make(map[string]string, len(rows))
	for _, r := range rows {
		out[r.ID] = r.CompanyID
	}
	return out, err
}

// Live returns every job open or on hold, by id with its company, in the
// caller's transaction (the lists' "on a job now" and "with open jobs").
func (m *Module) Live(ctx context.Context, tx pgx.Tx) (map[string]string, error) {
	rows, err := store.New(tx).LiveJobs(ctx)
	out := make(map[string]string, len(rows))
	for _, r := range rows {
		out[r.ID] = r.CompanyID
	}
	return out, err
}
