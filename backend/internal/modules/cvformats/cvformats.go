// Package cvformats makes formatted CVs: the candidate's profile, work
// history and education filled into a Word template (the built-in standard
// one, or the company's own), saved as the candidate's formatted CV.
//
// Contact details are left out unless asked (so the client goes through the
// recruiter), and salary is included only when asked by someone who may see
// it. Templates are ordinary .docx files with {{placeholders}} (docx.go); an
// upload using unknown ones is refused, saying which.
//
// Layout (the same in every module):
//
//	cvformats.go  the module's public API and what it needs from other modules
//	docx.go       filling Word templates (unit tested)
//	standard.go   the built-in template
//	domain.go     what fills a template, from a candidate (unit tested)
//	service.go    use cases: one transaction each
//	contact_*.go  formatted CVs that show the candidate's contact details: telling
//	              one (pure), cleaning those made before 1.254.14, the list of them
//	http.go       HTTP handlers: contract types <-> service calls
//	internal/store generated SQL (db/queries/cvformats.sql); private to this module
package cvformats

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Application is the job a CV is made for (pipeline module).
type Application struct {
	CandidateID, JobTitle, CompanyName string
}

// Deps is what the module needs from other modules, each in the caller's
// transaction.
type Deps struct {
	// Candidates returns a candidate as the user may see them (candidates module).
	Candidates interface {
		ForCV(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Candidate, error)
		// Names is what some candidates are called, less those the user may not see.
		Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	}
	Applications interface {
		Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Application, error)
	}
	// Documents saves the result as the candidate's formatted CV (documents module).
	Documents interface {
		CheckFormattedCapacity(ctx context.Context, tx pgx.Tx, candidateID string, replace []string) error
		AddFormatted(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, fileName string, data []byte, replace []string) (string, func(), error)
		// ReplaceFormatted saves an edited one in place of the one it was made from (that one to the
		// Bin; a CV the candidate sent, tagged formatted, back among their own: DOCUMENT_LIMIT or
		// FILE_LIMIT when it does not fit, nothing changed).
		ReplaceFormatted(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, replaceID, fileName string, data []byte) (string, func(), error)
		// CleanFormatted is ReplaceFormatted for one HyPlug made again by itself: it keeps the place
		// the one replaced had among the candidate's CVs, no newer than one made since.
		CleanFormatted(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, replaceID, fileName string, data []byte) (string, func(), error)
		// FormattedName is a formatted CV's file name.
		FormattedName(ctx context.Context, tx pgx.Tx, documentID string) (string, error)
		// RenameFormatted gives one a new file name and returns the name it had.
		RenameFormatted(ctx context.Context, tx pgx.Tx, documentID, fileName string) (string, error)
		// RemakePDFs has the PDFs of formatted CVs made again where they are from
		// before PDFs were compared with their Word file, those in first before
		// the others, at most limit on their way at a time; how many.
		RemakePDFs(ctx context.Context, tx pgx.Tx, tenantID string, first []string, limit int) (int, error)
	}
	Tenants interface {
		TenantName(ctx context.Context, tx pgx.Tx, tenantID string) (string, error)
	}
	Users interface {
		UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
		// AgencyAddress tells an email address of the company's own: its team's, or at the domain of one of them.
		AgencyAddress(ctx context.Context, tx pgx.Tx) (func(email string) bool, error)
	}
	// SourceCVs gives a CV to format CV Studio's way and a signed link to it (documents module).
	SourceCVs interface {
		SourceCV(ctx context.Context, tx pgx.Tx, id string) (SourceCV, string, error)
		// NewestCV is the candidate's newest CV they sent of these content
		// types (their CV first); "" when none.
		NewestCV(ctx context.Context, tx pgx.Tx, candidateID string, contentTypes []string) (string, error)
	}
	// Files reads a document's file, to check it before it goes to a client
	// (documents module; NOT_FOUND when the user may not see it).
	Files interface {
		// CandidateCVs are a candidate's CVs that are not in the Bin, newest
		// first, with their text; with onlyID, only that one of theirs.
		CandidateCVs(ctx context.Context, tx pgx.Tx, candidateID, onlyID string) ([]CandidateCV, error)
		// ContactsInOwnCVs are the contact details read from the CVs the
		// candidate sent, on their profile or not.
		ContactsInOwnCVs(ctx context.Context, tx pgx.Tx, candidateID string) ([]Contact, error)
		FormattedFile(ctx context.Context, tx pgx.Tx, documentID string) (FormattedFile, error)
		// FormattedOwner is whose a document is and its source, without its file.
		FormattedOwner(ctx context.Context, tx pgx.Tx, documentID string) (candidateID, source string, err error)
		// FormattedCVsAfter is up to limit formatted CVs after one, by id, those in the Bin too.
		FormattedCVsAfter(ctx context.Context, tx pgx.Tx, after string, limit int) ([]MadeCV, error)
		// FormattedCVs are those of some formatted CVs not deleted for good, those in the Bin too, without their text.
		FormattedCVs(ctx context.Context, tx pgx.Tx, ids []string) ([]MadeCV, error)
		// StillThere is which CVs are, not deleted nor in the Bin.
		StillThere(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error)
	}
	// AI is the company's AI provider, if it has one and allowance left this
	// month, and the company's AI use, where each run's tokens are recorded
	// (aiusage).
	AI interface {
		Allowed(ctx context.Context, tx pgx.Tx, tenantID, feature string) (*api.AiAccess, bool, error)
		RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
	}
}

// Module is the cvformats module.
type Module struct {
	HTTP *HTTP
	svc  *Service
}

// Finished is a CV Studio run that is done or failed.
type Finished struct {
	ID, CandidateID string
	Failed, Blind   bool
	At              time.Time
}

// FinishedBy is the CV Studio runs userID started that finished since then,
// newest first, for their notifications (in tx: candidates they may not see
// are left out).
func (m *Module) FinishedBy(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Finished, error) {
	rows, err := store.New(tx).StudioCvsFinishedBy(ctx, store.StudioCvsFinishedByParams{UserID: userID, Since: &since})
	out := make([]Finished, 0, len(rows))
	for _, r := range rows {
		if r.FinishedAt == nil {
			continue
		}
		out = append(out, Finished{ID: r.ID, CandidateID: r.CandidateID, Failed: r.Status == "failed", Blind: r.Blind, At: *r.FinishedAt})
	}
	return out, err
}

// JobHandlers returns the handlers for this module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCvStudioFormatted: m.svc.saveStudio, api.JobKindCvStudioRendered: m.svc.saveRendered,
		api.JobKindCvContactCheck: m.svc.checkContacts, api.JobKindCvContactsFound: m.svc.contactsFound}
}

// DeadJobHandlers keep an edit, with why, when laying it out was given up,
// and have the look through the CVs already made go on past a few given up.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCvRenderStudio: m.svc.renderDead, api.JobKindCvStudioRendered: m.svc.savedDead,
		api.JobKindCvContactCheck: m.svc.checkGivenUp, api.JobKindCvFindContacts: m.svc.notLookedThrough, api.JobKindCvContactsFound: m.svc.notLookedThrough}
}

// New wires the module. Templates are kept in files, up to maxUploadBytes.
func New(pool *pgxpool.Pool, deps Deps, files *blob.Store, maxUploadBytes int64) *Module {
	svc := &Service{pool: pool, deps: deps, files: files}
	return &Module{HTTP: &HTTP{svc: svc, maxUploadBytes: maxUploadBytes}, svc: svc}
}

// UseTimeZone sets the agency's time zone: the date a formatted CV carries is
// the agency's day (before 8 am in Malaysia UTC is still at the day before).
func (m *Module) UseTimeZone(loc *time.Location) { m.svc.zone = loc }

func (s *Service) today() time.Time {
	if s.zone == nil {
		return time.Now()
	}
	return time.Now().In(s.zone)
}
