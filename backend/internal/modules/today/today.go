// Package today is the dashboard's one Today list (1.191.0): what needs the
// user, best first. It replaced the dashboard's Needs you today, Your
// tasks, Offers to approve, Lead follow-ups and My upcoming interviews, and
// adds new applicants to screen, the client's answers on shortlist links,
// notes that tag the user, and what has gone quiet (a client who opened a
// link and has not answered, candidates at Submitted with no answer, an
// interview with no feedback), each with a chaser drafted from a plain
// template. Nothing is copied: the list is worked out from the other
// modules' records when asked, as the user (so they see only what they may
// see), and nothing is sent from here (a chaser is a draft for the email
// composer). It holds only the user's own work (1.196.4), for an owner as
// for a recruiter: their jobs, offers, links, interviews, notes, tasks and
// leads, and the approvals asked of them; never a teammate's. This module
// keeps only each user's marks on the rows: done, later (until a time) and
// stop (no more chasers for that item), and what they finished in the last
// 30 days (their Archive, 1.259.0), by ids and numbers alone.
//
// Layout (the same in every module):
//
//	today.go       the module's public API: what internal/app and other modules may use
//	domain.go      the rows' shared rules: keys, ranking, marks, times (unit tested)
//	facts.go       what brings a done row back (unit tested)
//	rows_*.go      each kind of row, made from plain values (unit tested)
//	archive.go     what was finished: its days, pages and words (unit tested)
//	service.go     use cases: one transaction each, rules + storage + audit
//	finished.go    the Archive's use cases, and reading its records at once
//	http.go        HTTP handlers: contract types <-> service calls; no business rules
//	internal/store generated SQL (db/queries/today.sql); private to this module
package today

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Sources is what the list is made from, read from the modules that own
// the records, each in the caller's transaction (scoped to the user, so
// row-level security leaves out what they may not see).
type Sources interface {
	// YourJobs is the open jobs the user owns (at most 100).
	YourJobs(ctx context.Context, tx pgx.Tx, userID string) ([]string, error)
	// LapsingOffers is the offers still open, sent or not, to be answered by a
	// day from from to to (days), all the user may see, with who made, asked
	// for or sent each.
	LapsingOffers(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Offer, error)
	// OffersToApprove is the offers waiting for an approval the user did not ask for.
	OffersToApprove(ctx context.Context, tx pgx.Tx, userID string) ([]Offer, error)
	// ClientAnswers is the client's answers since then on the links the user sent
	// (and on the user's jobs, those on links of people no longer on the team).
	ClientAnswers(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Answer, error)
	// NewApplicants is who applied themselves to these jobs since then and is still at Applied.
	NewApplicants(ctx context.Context, tx pgx.Tx, jobIDs []string, since time.Time) ([]Sitting, error)
	// AtStage is the applications on these jobs at a stage since before then.
	AtStage(ctx context.Context, tx pgx.Tx, jobIDs []string, stage string, before time.Time) ([]Sitting, error)
	// Interviews is the scheduled interviews the user interviews on or arranged starting in [from, to).
	Interviews(ctx context.Context, tx pgx.Tx, userID string, from, to time.Time) ([]Interview, error)
	// FeedbackDue is the interviews that took place where the user owes feedback.
	FeedbackDue(ctx context.Context, tx pgx.Tx, userID string) ([]Interview, error)
	// QuietInterviews is the user's interviews that ended in [after, before) with no feedback.
	QuietInterviews(ctx context.Context, tx pgx.Tx, userID string, after, before time.Time) ([]Interview, error)
	// DoNotContact reports whether a candidate withdrew consent to be contacted (never told an answer).
	DoNotContact(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error)
	// LastArranged is when an interview was last arranged on each application (none: left out).
	LastArranged(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]time.Time, error)
	// QuietLinks is the links the user sent that the client opened before then and has not answered.
	QuietLinks(ctx context.Context, tx pgx.Tx, userID string, openedBefore time.Time) ([]Link, error)
	// Mentions is the notes since then that tag the user (those they may read), named.
	Mentions(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Mention, error)
	// Tasks is the user's open tasks, any day, named.
	Tasks(ctx context.Context, tx pgx.Tx, userID string) ([]Task, error)
	// TickTask ticks one of the user's tasks off or back on (false: not theirs).
	TickTask(ctx context.Context, tx pgx.Tx, userID, taskID string, done bool) (bool, error)
	// DoneTasks is the user's tasks ticked off since then, wherever they
	// ticked them, newest first.
	DoneTasks(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]DoneTask, error)
	// TasksByID is some of the user's tasks, open or done, named (those deleted are left out).
	TasksByID(ctx context.Context, tx pgx.Tx, userID string, ids []string) ([]Task, error)
	// NotAFit closes an application as not qualified (the pipeline's rules, permission and audit).
	NotAFit(ctx context.Context, tx pgx.Tx, p authz.Principal, applicationID string, version int) error
	// FollowUpSent records a lead's follow-up as sent (the lead's own Sent, its permission and audit), and calls FollowedUp.
	FollowUpSent(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID string, version int) error
	// Tags is some notes with what each is on and who tagged the user there,
	// named (those deleted, or on a record they do not see, are left out).
	Tags(ctx context.Context, tx pgx.Tx, userID string, noteIDs []string) ([]Mention, error)
	// AutomationNames and LeadNames name them ("Accountant · Maju Foods"; missing ones are left out).
	AutomationNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	LeadNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	// People names candidates, each by the id asked for: one merged into
	// another is the one kept (those deleted or not seen are left out).
	People(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Named, error)
	// WaitingForOK is the automation emails waiting for an OK (all the user
	// may see), each with who must give it.
	WaitingForOK(ctx context.Context, tx pgx.Tx) ([]AutomationRun, error)
	// LeadFollowUps is the follow-ups due today of the leads the user
	// follows up (Leads › Today's lists everyone's).
	LeadFollowUps(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]FollowUp, error)
	// PossibleMatches is who Bola found since then who could fit the open
	// and on-hold jobs the user owns (1.218.0), named, the newest first.
	PossibleMatches(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]JobMatches, error)
	// CallAgain is who HyPlug already had, fits the open jobs the user owns
	// and is worth a call again, as lately noted and still so (1.278.0), named,
	// the newest first.
	CallAgain(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]JobMatches, error)
	// LeadPitches is the ads of companies that are hiring the user was told
	// of, each with who can be pitched for it, still to do (1.283.0): clients
	// first, then the newest.
	LeadPitches(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]LeadPitch, error)
	// Applications names applications (missing ones are left out).
	Applications(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Application, error)
	// Jobs names jobs, with their hiring contact (missing ones are left out).
	Jobs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Job, error)
	// Contacts names contacts (missing ones are left out).
	Contacts(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Contact, error)
	// ContactsByEmail finds contacts by address: address -> contact id.
	ContactsByEmail(ctx context.Context, tx pgx.Tx, addresses []string) (map[string]string, error)
}

// JobMatches is who Bola found who could fit a job (or is worth a call
// again for it), the newest first.
type JobMatches struct {
	JobID  string
	People []Named
	At     time.Time // when the newest was noted, shown or not (the row's key: only someone new makes it anew)
}

// Named is a candidate and their name.
type Named struct{ ID, Name string }

// LeadPitch is a company that is hiring and who is worth pitching to it, the best first.
type LeadPitch struct {
	LeadID, Title, CompanyName, CompanyID string
	Of                                    string // the company, however its ads write its name: one of its ads shows at a time
	Client                                bool   // the agency counts it as a client
	PostedDays                            *int   // how many days ago its ad was posted, when it says
	ToldAt                                time.Time
	People                                []Named
}

// Offer is an offer: one that lapses (Due), or waits for approval (At).
type Offer struct {
	ID, ApplicationID string
	Due               time.Time  // the day it lapses (midnight UTC)
	Made              time.Time  // when it was made (one that lapses)
	At                *time.Time // sent, or sent for approval (nil: never sent)
	// By is who made it, asked for its approval or sent it as its approver
	// (a lapsing offer: whose it is, besides the job's owner).
	By []string
}

// Answer is a client's answer on a shortlist link.
type Answer struct {
	ID, ApplicationID, JobID string
	// Decision is approved, rejected or question; "" when the client took
	// it back since (no row then).
	Decision string
	Comment  string // the client's (with a question, the question)
	At       time.Time
}

// Sitting is an application at a stage since a time.
type Sitting struct {
	ID, JobID, CandidateID string
	Version                int
	Channel                *string
	CreatedAt, Since       time.Time
}

// Interview is an interview of the user's.
type Interview struct {
	ID, ApplicationID, Title string
	StartsAt, EndsAt         time.Time
}

// Link is a shortlist link the client opened and has not answered.
type Link struct {
	ID, JobID string
	ContactID string // the contact it was emailed to, when known
	OpenedAt  time.Time
	// LastOpenedAt is the client's latest visit (OpenedAt: the first).
	LastOpenedAt time.Time
	Waiting      int
}

// Mention is a note that tags the user, or a reply under it that does
// (ReplyID); their words are never in the list.
type Mention struct {
	NoteID, SubjectType, SubjectID, SubjectName, AuthorName string
	ReplyID                                                 string
	Yourself                                                bool
	Answered                                                bool // they replied under the note since
	At                                                      time.Time
}

// Task is one of the user's tasks (Tasks: open ones; TasksByID: done ones too).
type Task struct {
	ID, Title     string
	DueOn         time.Time // a day (midnight UTC)
	ApplicationID string
	// A note's reminder: the note and the record it is on.
	NoteID, SubjectType, SubjectID, SubjectName string
	Done                                        bool
	// Unlinked: it was about an application that has gone since.
	Unlinked bool
}

// DoneTask is one of the user's tasks ticked off at At.
type DoneTask struct {
	ID string
	At time.Time
}

// AutomationRun is an automation's emails about one application waiting for an OK.
type AutomationRun struct {
	AutomationID, Automation     string
	JobID, JobTitle, CompanyName string
	// Approver is who must give the OK (the job's owner or a placement's
	// credited recruiter, else the automation's maker, whoever of them
	// may); "" when neither may: then it is every approver's.
	Approver string
	At       time.Time
	Since    time.Time // when its emails came up for the OK
}

// FollowUp is a lead's follow-up due today.
type FollowUp struct {
	LeadID, Title, CompanyName, CompanyID string
	Version, Nudges                       int
	Due                                   time.Time
	Since                                 *time.Time
	Subject, Body                         string
}

// Application is an application as the list names it.
type Application struct {
	ID, Stage                             string
	CandidateID, CandidateName, FirstName string
	JobID, JobTitle, CompanyID, Company   string
	Version                               int
	StageChangedAt                        time.Time
}

// Job is a job as the list names it.
type Job struct {
	ID, Title, CompanyID, Company string
	ContactID                     string // the hiring contact, "" for none
	OwnerID                       string // the recruiter it belongs to, "" for none
	Ended                         bool   // filled or closed
}

// Contact is a client's contact, for a chaser.
type Contact struct {
	ID, Name, Email string
}

// Settings is how the module is set up.
type Settings struct {
	TimeZone *time.Location // the agency's (HP_TIME_ZONE): "today", "tomorrow" and 8:00 are there
}

// Module is the today module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, src Sources, cfg Settings) *Module {
	if cfg.TimeZone == nil {
		cfg.TimeZone = time.UTC
	}
	svc := &Service{pool: pool, src: src, zone: cfg.TimeZone, now: time.Now}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// UseClock replaces the clock (tests: a row put off comes back).
func (m *Module) UseClock(now func() time.Time) { m.service.now = now }

// ForgetOldDone deletes what was finished over 30 days ago from every
// person's Archive, in every company (the worker's upkeep). Only there: a
// done row stays off the list, and a task keeps its own record. Returns how
// many went.
func (m *Module) ForgetOldDone(ctx context.Context) (int, error) {
	n, err := store.New(m.service.pool).ForgetOldDone(ctx)
	return int(n), err
}

// FollowedUp keeps a lead's follow-up p sent in their Archive, wherever they
// pressed Sent (the list, Leads › Today's follow-ups, the lead's page), in
// the caller's transaction.
func (m *Module) FollowedUp(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID string) error {
	if !p.Can(api.PermissionTodayRead) { // no Today list of theirs to keep it for
		return nil
	}
	now := m.service.now()
	return archive(ctx, tx, Finished{Key: KindLeadFollowUp + ":" + leadID, How: Sent, Fact: now, At: now})
}

// Pitched keeps a candidate p pitched to a lead's company in their Archive,
// wherever they did (the lead's page, from its Today row or not), in the
// caller's transaction.
func (m *Module) Pitched(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID, candidateID string) error {
	if !p.Can(api.PermissionTodayRead) {
		return nil
	}
	now := m.service.now()
	return archive(ctx, tx, Finished{Key: KindLeadPitch + ":" + leadID + ":" + candidateID, How: Sent, Fact: now, At: now, CandidateID: candidateID})
}

// ItemsIn is the user's Today list as they see it (at most Shown rows, best
// first), in the caller's transaction: what Bola reads (1.215.0).
func (m *Module) ItemsIn(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]Item, error) {
	items, err := m.service.items(ctx, tx, p, m.service.now())
	return items[:min(len(items), Shown)], err
}
