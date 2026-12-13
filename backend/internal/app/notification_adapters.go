package app

// The notifications module reads its list from the modules that own the
// records (jobs, pipeline, tasks, offers, interviews, formatted CVs, client answers, AI use, the audit log's security entries) and emails through
// identity and emails: these adapters are where they meet.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiusage"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notifications"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists"
)

type notificationSources struct{ m *Modules }

func (a notificationSources) OwnedJobs(ctx context.Context, tx pgx.Tx, userID string) ([]string, error) {
	return a.m.Jobs.OwnedBy(ctx, tx, userID)
}

func (a notificationSources) Applicants(ctx context.Context, tx pgx.Tx, jobIDs []string, since time.Time) ([]notifications.Record, error) {
	rows, err := a.m.Pipeline.ApplicantsSince(ctx, tx, jobIDs, since)
	out := make([]notifications.Record, len(rows))
	for i, r := range rows {
		out[i] = notifications.Record{ID: r.ID, ApplicationID: r.ID, At: r.At}
	}
	return out, err
}

func (a notificationSources) DueTasks(ctx context.Context, tx pgx.Tx, userID string, day time.Time) ([]notifications.Task, error) {
	rows, err := a.m.Automations.DueTasks(ctx, tx, userID, day)
	if err != nil {
		return nil, err
	}
	ids := map[string][]string{}
	for _, r := range rows {
		if r.SubjectType != nil && r.SubjectID != nil {
			ids[*r.SubjectType] = append(ids[*r.SubjectType], *r.SubjectID)
		}
	}
	names := map[string]map[string]string{}
	if len(ids) > 0 {
		if names, err = a.recordNames(ctx, tx, ids); err != nil {
			return nil, err
		}
	}
	out := make([]notifications.Task, len(rows))
	for i, r := range rows {
		out[i] = notifications.Task{ID: r.ID, Title: r.Title, DueOn: r.DueOn, ApplicationID: r.ApplicationID, CreatedAt: r.CreatedAt}
		if r.NoteID != nil && r.SubjectType != nil && r.SubjectID != nil { // a note's reminder, named as the user may see its record
			out[i].Reminder = &notifications.NoteReminder{NoteID: *r.NoteID, SubjectType: *r.SubjectType, SubjectID: *r.SubjectID,
				SubjectName: names[*r.SubjectType][*r.SubjectID]}
		}
	}
	return out, nil
}

func (a notificationSources) OffersToApprove(ctx context.Context, tx pgx.Tx, userID string) ([]notifications.Record, error) {
	rows, err := a.m.Offers.AwaitingApprovalBy(ctx, tx, userID)
	out := make([]notifications.Record, len(rows))
	for i, r := range rows {
		out[i] = notifications.Record{ID: r.ID, ApplicationID: r.ApplicationID, At: r.At}
	}
	return out, err
}

func (a notificationSources) Interviews(ctx context.Context, tx pgx.Tx, userID string, from, to time.Time) ([]notifications.Interview, error) {
	rows, err := a.m.Interviews.UpcomingFor(ctx, tx, userID, from, to)
	out := make([]notifications.Interview, len(rows))
	for i, r := range rows {
		out[i] = notifications.Interview{ID: r.ID, ApplicationID: r.ApplicationID, Title: r.Title, StartsAt: r.StartsAt, CreatedAt: r.CreatedAt}
	}
	return out, err
}

func (a notificationSources) FormattedCVs(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.FormattedCV, error) {
	runs, err := a.m.Cvformats.FinishedBy(ctx, tx, userID, since)
	if err != nil || len(runs) == 0 {
		return nil, err
	}
	ids := make([]string, len(runs))
	for i, r := range runs {
		ids[i] = r.CandidateID
	}
	names, err := a.m.Candidates.Briefs(ctx, tx, ids)
	out := make([]notifications.FormattedCV, 0, len(runs))
	for _, r := range runs {
		if b, ok := names[r.CandidateID]; ok { // a candidate since deleted is left out
			out = append(out, notifications.FormattedCV{ID: r.ID, CandidateID: r.CandidateID, CandidateName: b.Name, Blind: r.Blind, Failed: r.Failed, At: r.At})
		}
	}
	return out, err
}

func (a notificationSources) ClientAnswers(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.ClientAnswer, error) {
	rows, err := a.m.Shortlists.AnswersBy(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	// On the jobs they own, also the answers on links whose maker is no
	// longer on the team: someone still hears them.
	jobs, err := a.m.Jobs.OwnedBy(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	others, err := a.m.Shortlists.AnswersOnJobsBy(ctx, tx, jobs, userID, since)
	if err != nil {
		return nil, err
	}
	if len(others) > 0 {
		makers := make([]string, 0, len(others))
		for id := range others {
			makers = append(makers, id)
		}
		active, err := a.m.Identity.ActiveUsers(ctx, tx, makers)
		if err != nil {
			return nil, err
		}
		for maker, answers := range others {
			if _, ok := active[maker]; !ok {
				rows = append(rows, answers...)
			}
		}
		slices.SortFunc(rows, func(x, y shortlists.Answer) int { return y.At.Compare(x.At) })
	}
	return a.clientAnswers(ctx, tx, rows)
}

// clientAnswers says, for each, whether the candidate withdrew consent: they
// are never told of the client's answer (privacy).
func (a notificationSources) clientAnswers(ctx context.Context, tx pgx.Tx, rows []shortlists.Answer) ([]notifications.ClientAnswer, error) {
	if len(rows) == 0 {
		return nil, nil
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.CandidateID
	}
	withdrawn, err := a.m.Privacy.WithdrawnAmong(ctx, tx, ids)
	out := make([]notifications.ClientAnswer, len(rows))
	for i, r := range rows {
		out[i] = notifications.ClientAnswer{ID: r.ID, ApplicationID: r.ApplicationID, JobID: r.JobID, Decision: r.Decision, ChangedFrom: r.ChangedFrom,
			Comment: r.Comment, DoNotContact: withdrawn[r.CandidateID], At: r.At}
	}
	return out, err
}

func (a notificationSources) AILimits(ctx context.Context, tx pgx.Tx, now time.Time) ([]notifications.AILimit, error) {
	rows, err := a.m.AIUsage.Alerts(ctx, tx, now)
	out := make([]notifications.AILimit, len(rows))
	for i, r := range rows {
		out[i] = notifications.AILimit{Level: r.Level, At: r.ReachedAt, Month: r.Month, Until: r.ResetsAt,
			Scope: r.Scope, Feature: aiusage.FeatureLabel(r.Scope)}
	}
	return out, err
}

func (a notificationSources) SecurityEntries(ctx context.Context, tx pgx.Tx, actions []string, since time.Time) ([]notifications.SecurityEntry, error) {
	rows, err := a.m.AuditLog.Recent(ctx, tx, actions, since)
	out := make([]notifications.SecurityEntry, len(rows))
	for i, r := range rows {
		out[i] = notifications.SecurityEntry{ID: r.ID, Action: r.Action, At: r.CreatedAt, Actor: r.Actor, Subject: r.Subject, Changes: r.Changes}
		if r.EntityType == "user" {
			out[i].SubjectID = r.EntityID
		}
	}
	return out, err
}

func (a notificationSources) Applications(ctx context.Context, tx pgx.Tx, ids []string) (map[string]notifications.Application, error) {
	briefs, err := a.m.Pipeline.Briefs(ctx, tx, ids)
	out := make(map[string]notifications.Application, len(briefs))
	for id, b := range briefs {
		out[id] = notifications.Application{CandidateID: b.CandidateID, CandidateName: b.CandidateName, JobTitle: b.JobTitle, CompanyName: b.CompanyName}
	}
	return out, err
}

// notificationMailer sends the morning email to the user's own address, as
// an account notice (not a candidate or client email).
type notificationMailer struct{ m *Modules }

func (a notificationMailer) EmailUser(ctx context.Context, tx pgx.Tx, tenantID, userID, subject, body string) (bool, error) {
	contacts, err := a.m.Identity.ActiveContacts(ctx, tx, []string{userID})
	c, ok := contacts[userID]
	if err != nil || !ok {
		return false, err
	}
	return true, a.m.Emails.Notify(ctx, tx, tenantID, emails.Notice{To: []string{c.Email}, Subject: subject, Body: body, AccountNotice: true})
}

// Stale counts the contacts and companies nobody touched since then (as the
// user), each only when asked for.
func (a notificationSources) Stale(ctx context.Context, tx pgx.Tx, since time.Time, contacts, companies bool) (notifications.Stale, error) {
	var out notifications.Stale
	var err error
	if contacts {
		if out.Contacts, err = a.m.Contacts.Untouched(ctx, tx, since); err != nil {
			return out, err
		}
	}
	if companies {
		out.Companies, err = a.m.Companies.Untouched(ctx, tx, since)
	}
	return out, err
}
