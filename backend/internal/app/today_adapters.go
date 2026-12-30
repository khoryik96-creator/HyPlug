package app

// The dashboard's Today list (1.191.0) reads its rows from the modules that
// own the records (jobs, pipeline, offers, interviews, shortlists, notes,
// tasks and automations, leads, candidates and contacts): these adapters
// are where they meet. Each read is in the user's transaction.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type todaySources struct{ m *Modules }

// todayJobs is how many of the user's open jobs the list looks at.
const todayJobs = 100

func (a todaySources) YourJobs(ctx context.Context, tx pgx.Tx, userID string) ([]string, error) {
	open, err := a.m.Jobs.Open(ctx, tx, todayJobs, []string{userID})
	out := make([]string, len(open))
	for i, j := range open {
		out[i] = j.ID
	}
	return out, err
}

func (a todaySources) LapsingOffers(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]today.Offer, error) {
	rows, err := a.m.Offers.LapsingBetween(ctx, tx, from, to)
	out := make([]today.Offer, len(rows))
	for i, r := range rows {
		out[i] = today.Offer{ID: r.ID, ApplicationID: r.ApplicationID, Due: r.ExpiresOn, Made: r.MadeAt, At: r.SentAt, By: r.By}
	}
	return out, err
}

func (a todaySources) OffersToApprove(ctx context.Context, tx pgx.Tx, userID string) ([]today.Offer, error) {
	rows, err := a.m.Offers.AwaitingApprovalBy(ctx, tx, userID)
	out := make([]today.Offer, len(rows))
	for i, r := range rows {
		at := r.At
		out[i] = today.Offer{ID: r.ID, ApplicationID: r.ApplicationID, At: &at}
	}
	return out, err
}

func (a todaySources) ClientAnswers(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]today.Answer, error) {
	rows, err := notificationSources(a).ClientAnswers(ctx, tx, userID, since) // as the bell hears them
	out := make([]today.Answer, len(rows))
	for i, r := range rows {
		out[i] = today.Answer{ID: r.ID, ApplicationID: r.ApplicationID, JobID: r.JobID, Decision: r.Decision, Comment: r.Comment, At: r.At}
	}
	return out, err
}

func (a todaySources) NewApplicants(ctx context.Context, tx pgx.Tx, jobIDs []string, since time.Time) ([]today.Sitting, error) {
	rows, err := a.m.Pipeline.NewApplicants(ctx, tx, jobIDs, since)
	out := make([]today.Sitting, len(rows))
	for i, r := range rows {
		out[i] = today.Sitting(r)
	}
	return out, err
}

func (a todaySources) AtStage(ctx context.Context, tx pgx.Tx, jobIDs []string, stage string, before time.Time) ([]today.Sitting, error) {
	rows, err := a.m.Pipeline.AtStageSince(ctx, tx, jobIDs, stage, before)
	out := make([]today.Sitting, len(rows))
	for i, r := range rows {
		out[i] = today.Sitting(r)
	}
	return out, err
}

func (a todaySources) Interviews(ctx context.Context, tx pgx.Tx, userID string, from, to time.Time) ([]today.Interview, error) {
	rows, err := a.m.Interviews.UpcomingFor(ctx, tx, userID, from, to)
	out := make([]today.Interview, len(rows))
	for i, r := range rows {
		out[i] = today.Interview{ID: r.ID, ApplicationID: r.ApplicationID, Title: r.Title, StartsAt: r.StartsAt}
	}
	return out, err
}

func (a todaySources) FeedbackDue(ctx context.Context, tx pgx.Tx, userID string) ([]today.Interview, error) {
	rows, err := a.m.Interviews.FeedbackDueBy(ctx, tx, userID)
	out := make([]today.Interview, len(rows))
	for i, r := range rows {
		out[i] = today.Interview(r)
	}
	return out, err
}

func (a todaySources) QuietInterviews(ctx context.Context, tx pgx.Tx, userID string, after, before time.Time) ([]today.Interview, error) {
	rows, err := a.m.Interviews.QuietFor(ctx, tx, userID, after, before)
	out := make([]today.Interview, len(rows))
	for i, r := range rows {
		out[i] = today.Interview(r)
	}
	return out, err
}

func (a todaySources) DoNotContact(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error) {
	return a.m.Privacy.DoNotContact(ctx, tx, candidateID)
}

func (a todaySources) LastArranged(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]time.Time, error) {
	return a.m.Interviews.LastArranged(ctx, tx, applicationIDs)
}

// QuietLinks finds the contact each link was emailed to by its address
// (as the user may see contacts).
func (a todaySources) QuietLinks(ctx context.Context, tx pgx.Tx, userID string, openedBefore time.Time) ([]today.Link, error) {
	rows, err := a.m.Shortlists.QuietLinksBy(ctx, tx, userID, openedBefore)
	if err != nil {
		return nil, err
	}
	var addresses []string
	for _, r := range rows {
		if r.EmailedTo != "" {
			addresses = append(addresses, r.EmailedTo)
		}
	}
	byEmail, err := a.ContactsByEmail(ctx, tx, addresses)
	out := make([]today.Link, len(rows))
	for i, r := range rows {
		out[i] = today.Link{ID: r.ID, JobID: r.JobID, ContactID: byEmail[r.EmailedTo], OpenedAt: r.OpenedAt, LastOpenedAt: r.LastOpenedAt, Waiting: r.Waiting}
	}
	return out, err
}

func (a todaySources) Mentions(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]today.Mention, error) {
	// Only those that tag them with @, a note or a reply: a meeting they joined,
	// or a reply that does not tag them, asks nothing more of them (the bell says it).
	tags, err := a.m.Notes.MentionsOf(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	answered := map[string]bool{} // by note, and by the reply that tags them
	for _, t := range tags {
		answered[t.NoteID+t.ReplyID] = t.Answered
	}
	rows, err := notificationSources(a).named(ctx, tx, tags) // named as the bell names them
	out := make([]today.Mention, len(rows))
	for i, r := range rows { // never the note's words
		out[i] = today.Mention{NoteID: r.NoteID, ReplyID: r.ReplyID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, SubjectName: r.SubjectName,
			AuthorName: r.AuthorName, Yourself: r.Yourself, Answered: answered[r.NoteID+r.ReplyID], At: r.At}
	}
	return out, err
}

func (a todaySources) TickTask(ctx context.Context, tx pgx.Tx, userID, taskID string, done bool) (bool, error) {
	return a.m.Automations.TickTask(ctx, tx, userID, taskID, done)
}

func (a todaySources) DoneTasks(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]today.DoneTask, error) {
	rows, err := a.m.Automations.DoneTasks(ctx, tx, userID, since)
	out := make([]today.DoneTask, len(rows))
	for i, r := range rows {
		out[i] = today.DoneTask{ID: r.ID, At: r.At}
	}
	return out, err
}

func (a todaySources) NotAFit(ctx context.Context, tx pgx.Tx, p authz.Principal, applicationID string, version int) error {
	return a.m.Pipeline.NotAFit(ctx, tx, p, applicationID, version)
}

func (a todaySources) FollowUpSent(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID string, version int) error {
	return a.m.Leads.SentIn(ctx, tx, p, leadID, version)
}

func (a todaySources) WaitingForOK(ctx context.Context, tx pgx.Tx) ([]today.AutomationRun, error) {
	rows, err := a.m.Automations.WaitingForOK(ctx, tx)
	out := make([]today.AutomationRun, len(rows))
	for i, r := range rows {
		out[i] = today.AutomationRun{AutomationID: r.AutomationID, Automation: r.Automation, JobID: r.JobID, JobTitle: r.JobTitle,
			CompanyName: r.CompanyName, Approver: r.Approver, At: r.At, Since: r.Since}
	}
	return out, err
}

func (a todaySources) LeadFollowUps(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]today.FollowUp, error) {
	rows, err := a.m.Leads.DueFollowUps(ctx, tx, p)
	out := make([]today.FollowUp, len(rows))
	for i, r := range rows {
		out[i] = today.FollowUp{LeadID: r.LeadID, Title: r.Title, CompanyName: r.CompanyName, Version: r.Version, Nudges: r.Nudges,
			Due: r.Due, Since: r.Since, Subject: r.Draft.Subject, Body: r.Draft.Body}
		if r.CompanyID != nil {
			out[i].CompanyID = *r.CompanyID
		}
	}
	return out, err
}
