package today

// Reading what the list is made from: each kind only when the user may see
// it (their permissions), from the modules that own the records, in the
// user's transaction (so the records' own visibility rules apply too).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const day = 24 * time.Hour

// ids collects ids once each, in order.
type ids struct {
	list []string
	seen map[string]bool
}

func (x *ids) add(id string) {
	if id == "" || x.seen[id] {
		return
	}
	if x.seen == nil {
		x.seen = map[string]bool{}
	}
	x.seen[id] = true
	x.list = append(x.list, id)
}

func (s *Service) gather(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time) (Inputs, error) {
	in := Inputs{May: May{
		TickTasks: p.Can(api.PermissionAutomationsTasksUpdate), Move: p.Can(api.PermissionPipelineUpdate), FollowLeads: p.Can(api.PermissionLeadsManage),
	}}
	var apps, jobs ids
	var err error
	if err = s.gatherPipeline(ctx, tx, p, now, &in, &apps, &jobs); err != nil {
		return in, err
	}
	if err = s.gatherPeople(ctx, tx, p, now, &in, &apps); err != nil {
		return in, err
	}
	if in.Apps, err = s.src.Applications(ctx, tx, apps.list); err != nil {
		return in, err
	}
	if len(in.Answers) > 0 {
		answered := make([]string, len(in.Answers))
		for i, a := range in.Answers {
			answered[i] = a.ApplicationID
		}
		if in.Arranged, err = s.src.LastArranged(ctx, tx, answered); err != nil {
			return in, err
		}
		if in.NoContact, err = s.noContact(ctx, tx, in); err != nil {
			return in, err
		}
	}
	for _, iv := range in.QuietInterviews {
		if a, ok := in.Apps[iv.ApplicationID]; ok {
			jobs.add(a.JobID)
		}
	}
	if in.Jobs, err = s.src.Jobs(ctx, tx, jobs.list); err != nil {
		return in, err
	}
	if !p.Can(api.PermissionContactsRead) { // the chasers are drafted to no one
		return in, nil
	}
	var contacts ids
	for _, l := range in.Links {
		contacts.add(l.ContactID)
	}
	for _, j := range in.Jobs {
		contacts.add(j.ContactID)
	}
	in.Contacts, err = s.src.Contacts(ctx, tx, contacts.list)
	return in, err
}

// noContact is which of the answered candidates withdrew consent.
func (s *Service) noContact(ctx context.Context, tx pgx.Tx, in Inputs) (map[string]bool, error) {
	out := map[string]bool{}
	for _, ans := range in.Answers {
		a, ok := in.Apps[ans.ApplicationID]
		if !ok {
			continue
		}
		if _, seen := out[a.CandidateID]; seen {
			continue
		}
		no, err := s.src.DoNotContact(ctx, tx, a.CandidateID)
		if err != nil {
			return nil, err
		}
		out[a.CandidateID] = no
	}
	return out, nil
}

// gatherPipeline reads offers, the client's answers and links, and the
// jobs: new applicants and who sits at Submitted on the user's own jobs,
// and who waits on those and on the dashboard's open jobs (lapsing offers
// and who waits are what the dashboard's Needs you today showed, 1.191.0).
func (s *Service) gatherPipeline(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, in *Inputs, apps, jobs *ids) error {
	today := Day(now, s.zone)
	var yours []string
	var err error
	if p.Can(api.PermissionPipelineRead) {
		if yours, err = s.src.YourJobs(ctx, tx, p.UserID); err != nil {
			return err
		}
	}
	in.Yours = make(map[string]bool, len(yours))
	for _, id := range yours {
		in.Yours[id] = true
	}
	if p.Can(api.PermissionOffersRead) { // every offer the user may see, as Needs you today listed them
		if in.Lapsing, err = s.src.LapsingOffers(ctx, tx, today, today.AddDate(0, 0, OfferDays)); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionOffersApprove) {
		if in.ToApprove, err = s.src.OffersToApprove(ctx, tx, p.UserID); err != nil {
			return err
		}
	}
	for _, o := range append(append([]Offer{}, in.Lapsing...), in.ToApprove...) {
		apps.add(o.ApplicationID)
	}
	if p.Can(api.PermissionShortlistsShare) {
		if in.Answers, err = s.src.ClientAnswers(ctx, tx, p.UserID, now.Add(-AnswerDays*day)); err != nil {
			return err
		}
		if in.Links, err = s.src.QuietLinks(ctx, tx, p.UserID, now.Add(-LinkQuietDays*day)); err != nil {
			return err
		}
		for _, a := range in.Answers {
			apps.add(a.ApplicationID)
		}
		for _, l := range in.Links {
			jobs.add(l.JobID)
		}
	}
	if !p.Can(api.PermissionPipelineRead) {
		return nil
	}
	if len(yours) > 0 {
		if in.Applicants, err = s.src.NewApplicants(ctx, tx, yours, now.Add(-ApplicantDays*day)); err != nil {
			return err
		}
		if in.Submitted, err = s.src.AtStage(ctx, tx, yours, "submitted", now.Add(-SubmittedDays*day)); err != nil {
			return err
		}
	}
	// Who waits: on the user's jobs and on the dashboard's open jobs (the team's newest).
	var watched ids
	for _, id := range yours {
		watched.add(id)
	}
	dashboard, err := s.src.DashboardJobs(ctx, tx)
	if err != nil {
		return err
	}
	for _, id := range dashboard {
		watched.add(id)
	}
	if len(watched.list) > 0 {
		if in.Waiting, err = s.src.Waiting(ctx, tx, watched.list); err != nil {
			return err
		}
	}
	for _, a := range append(append([]Sitting{}, in.Applicants...), in.Submitted...) {
		apps.add(a.ID)
		jobs.add(a.JobID)
	}
	for _, w := range in.Waiting {
		jobs.add(w.JobID)
	}
	return nil
}

// gatherPeople reads the user's interviews, mentions, tasks, the emails
// waiting for an OK and the lead follow-ups.
func (s *Service) gatherPeople(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, in *Inputs, apps *ids) error {
	var err error
	if p.Can(api.PermissionInterviewsRead) {
		start, _ := DayStart(now, s.zone)
		if in.Interviews, err = s.src.Interviews(ctx, tx, p.UserID, start, start.AddDate(0, 0, InterviewAhead+1)); err != nil {
			return err
		}
		if in.QuietInterviews, err = s.src.QuietInterviews(ctx, tx, p.UserID, now.Add(-QuietUpTo*day), now.Add(-InterviewDays*day)); err != nil {
			return err
		}
		if p.Can(api.PermissionInterviewsFeedback) {
			if in.FeedbackDue, err = s.src.FeedbackDue(ctx, tx, p.UserID); err != nil {
				return err
			}
		}
		for _, list := range [][]Interview{in.Interviews, in.QuietInterviews, in.FeedbackDue} {
			for _, iv := range list {
				apps.add(iv.ApplicationID)
			}
		}
	}
	if p.Can(api.PermissionNotesRead) {
		if in.Mentions, err = s.src.Mentions(ctx, tx, p.UserID, now.Add(-MentionDays*day)); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionAutomationsTasksRead) {
		if in.Tasks, err = s.src.Tasks(ctx, tx, p.UserID); err != nil {
			return err
		}
		for _, t := range in.Tasks {
			apps.add(t.ApplicationID)
		}
	}
	if p.Can(api.PermissionAutomationsApprove) {
		if in.Runs, err = s.src.WaitingForOK(ctx, tx); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionLeadsRead) {
		in.FollowUps, err = s.src.LeadFollowUps(ctx, tx, p)
	}
	return err
}
