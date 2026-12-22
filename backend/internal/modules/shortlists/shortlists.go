// Package shortlists is client shortlist links. A recruiter picks some of a
// job's candidates, each with any one of their CVs (made by HyPlug, blind or
// with the name, or uploaded), and gets a link for the client, who needs no
// account: the public page shows only those candidates and CVs (the page
// itself never has their email or phone; what a CV itself shows, the
// recruiter was told before making the link), and the client approves or rejects each one with an optional comment, or
// asks a question about them first. The answer moves the application
// (approved: interview; rejected: closed as client rejected, the comment as
// the note; a question: not at all) and is on the job's and the candidate's
// activity. For 30 minutes the client can take an answer back ("Change my
// answer"): the application goes back where it was. The page shows the link
// maker's name, email and phone so the client can reach them.
//
// Only a hash of each link's secret token is kept. Links expire and can be
// revoked; a candidate who withdraws consent drops off every link.
//
// Layout (the same in every module):
//
//	shortlists.go   the module's public API and what it needs from other modules
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	cvs.go          which CV of a candidate to offer first, and the name the client sees
//	service.go      use cases for signed-in users: one transaction each
//	public.go       the client's page (no sign-in)
//	answers.go      the client's answers on it, and taking one back
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/shortlists.sql); private to this module
package shortlists

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ratelimit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// Job is the job a link is about (jobs and contacts modules).
type Job struct {
	Title        string
	ContactName  string
	ContactEmail *string // the hiring contact's; nil when there is none
}

// Application is a candidate on a job (pipeline module).
type Application struct {
	JobID, CandidateID, CandidateName, Stage string
}

// Move is what an answer did to an application: the stage it is at
// afterwards ("" when it is gone) and, when the answer moved it, the stage
// and the job's own stage (step) it left (From "" when it did not move),
// since when it had been there (FromSince), and its version once moved (a
// move anyone made since changes it; 0 unknown).
type Move struct {
	Stage, From string
	FromStep    *string
	FromSince   *time.Time
	Version     int32
}

// Recruiter is how the client reaches whoever made the link (identity module).
type Recruiter struct {
	Name, Email string
	Phone       string // "" when they gave none
}

// CVFile is a CV's file as the client gets it.
type CVFile struct {
	Name        string // what it downloads as: the label, never the stored file's name
	ContentType string // what the file is, as its bytes say: decides the name's ending
	Data        []byte
}

// CVName is what a CV on a link is now: its file name in HyPlug, the type of
// the file the client gets, and when it was added or made.
type CVName struct {
	FileName, ClientType string
	CreatedAt            time.Time
}

// Mail is the email with the link to the hiring contact.
type Mail struct {
	To, Subject, Body string
	From              string // the recruiter: from their mailbox if connected
	FromName          string
}

// Deps are what this module needs from others, each in the caller's transaction.
type Deps struct {
	Jobs interface {
		Job(ctx context.Context, tx pgx.Tx, id string) (Job, error) // NOT_FOUND when missing
	}
	Applications interface {
		Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Application, error)
		// Approved moves an application the client approved (to interview),
		// Rejected one they rejected; each says where it moved it.
		Approved(ctx context.Context, tx pgx.Tx, id string) (Move, error)
		Rejected(ctx context.Context, tx pgx.Tx, id, comment string) (Move, error)
		// TakenBack puts an application back where an answer moved it from,
		// while no one has moved it since; it returns the stage it is at
		// afterwards ("" when it is gone).
		TakenBack(ctx context.Context, tx pgx.Tx, id string, m Move) (string, error)
	}
	Candidates interface {
		Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	}
	CVs interface {
		// ForClient is a candidate's CVs that may go to a client, newest
		// first, with what each one shows; with onlyID, only that one, when
		// it is theirs. NOT_FOUND when p may not see the candidate.
		ForClient(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID, onlyID string) (ClientCVs, error)
		// EnsurePDF has a Word file's PDF copy made when it has none, so the
		// client can read it on the page.
		EnsurePDF(ctx context.Context, tx pgx.Tx, tenantID, documentID string) error
		// File is the CV's PDF copy when it has one, else its file.
		File(ctx context.Context, tx pgx.Tx, documentID string) (CVFile, error)
		// Names is what some CVs are now; those deleted or in the Bin are left out.
		Names(ctx context.Context, tx pgx.Tx, documentIDs []string) (map[string]CVName, error)
	}
	// Consent says whether a candidate withdrew consent (privacy module).
	Consent interface {
		DoNotContact(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error)
	}
	Users interface {
		UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
		TenantName(ctx context.Context, tx pgx.Tx, tenantID string) (string, error)
		// Contact is a user's name, email and phone; ok false when they are
		// not active (they left the team).
		Contact(ctx context.Context, tx pgx.Tx, id string) (r Recruiter, ok bool, err error)
	}
	// Mailer queues the email to the hiring contact (emails module).
	Mailer interface {
		Send(ctx context.Context, tx pgx.Tx, tenantID string, m Mail) error
	}
}

// Module is the shortlists module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module. publicURL is where people reach the web app (the
// links' address); timeZone is the agency's (the dates in emails).
func New(pool *pgxpool.Pool, deps Deps, publicURL string, timeZone *time.Location) *Module {
	if timeZone == nil {
		timeZone = time.UTC
	}
	svc := &Service{pool: pool, deps: deps, publicURL: publicURL, now: time.Now, loc: timeZone,
		limiter: ratelimit.New(time.Now, ratelimit.Limit{Window: time.Hour, Max: 120})}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// RecordSalaryViewsWith counts a link sent with a salary, in a note or in
// the CV (salaryview.ClientLink).
func (m *Module) RecordSalaryViewsWith(r salaryview.Recorder) { m.service.salaryViews = r }

// OnApplications says which of some applications are on a client link, in
// the caller's transaction: merging candidates keeps those, so the client's
// answer still moves the candidate.
func (m *Module) OnApplications(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]bool, error) {
	ids, err := store.New(tx).ApplicationsOnLinks(ctx, applicationIDs)
	out := make(map[string]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out, err
}

// MoveCandidate moves a merged duplicate's places on links to the candidate
// kept, in the merge's transaction.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// Answer is a client's answer on a link about a candidate.
type Answer struct {
	ID, ApplicationID, CandidateID, JobID string
	// Decision is approved, rejected or question; "" when the client took
	// it back since (and has not answered again).
	Decision string
	// ChangedFrom is the answer the client last took back ("" none).
	ChangedFrom string
	Comment     string    // the client's (the question itself), "" when none
	At          time.Time // the answer, or taking it back
}

func answerOf(id, applicationID, candidateID, jobID, decision, changedFrom, comment string, at time.Time) Answer {
	return Answer{ID: id, ApplicationID: applicationID, CandidateID: candidateID, JobID: jobID, Decision: decision, ChangedFrom: changedFrom, Comment: comment, At: at}
}

// AnswersBy is the client's answers since then on the links a user sent,
// newest first, in the caller's transaction (their bell).
func (m *Module) AnswersBy(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Answer, error) {
	rows, err := store.New(tx).AnswersOnLinksBy(ctx, store.AnswersOnLinksByParams{UserID: userID, Since: &since})
	out := make([]Answer, len(rows))
	for i, r := range rows {
		out[i] = answerOf(r.ID, r.ApplicationID, r.CandidateID, r.JobID, r.Decision, r.ChangedFrom, r.Comment, r.AnsweredAt)
	}
	return out, err
}

// AnswersOnJobsBy is the client's answers since then on links about jobIDs
// made by others than userID, by who made each (newest first), in the
// caller's transaction: the job's owner hears those whose maker left.
func (m *Module) AnswersOnJobsBy(ctx context.Context, tx pgx.Tx, jobIDs []string, userID string, since time.Time) (map[string][]Answer, error) {
	if len(jobIDs) == 0 {
		return map[string][]Answer{}, nil
	}
	rows, err := store.New(tx).AnswersOnJobLinks(ctx, store.AnswersOnJobLinksParams{JobIds: jobIDs, UserID: userID, Since: &since})
	out := map[string][]Answer{}
	for _, r := range rows {
		out[r.CreatedBy] = append(out[r.CreatedBy], answerOf(r.ID, r.ApplicationID, r.CandidateID, r.JobID, r.Decision, r.ChangedFrom, r.Comment, r.AnsweredAt))
	}
	return out, err
}
