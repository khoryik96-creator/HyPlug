package today

// Reading what the list is made from: each kind only when the user may see
// it (their permissions), from the modules that own the records, in the
// user's transaction (so the records' own visibility rules apply too). Of
// what they may see, only their own work makes rows (rows*.go): row-level
// security says what they may see, not whose work it is.

import (
	"context"
	"slices"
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

// only is the kinds of row to read for (empty: all).
type only []string

func (o only) wants(kinds ...string) bool {
	return len(o) == 0 || slices.ContainsFunc(kinds, func(k string) bool { return slices.Contains(o, k) })
}

func mayOf(p authz.Principal) May {
	return May{TickTasks: p.Can(api.PermissionAutomationsTasksUpdate), Move: p.Can(api.PermissionPipelineUpdate), FollowLeads: p.Can(api.PermissionLeadsManage)}
}

// gather reads what the rows of these kinds are made from (none given: every kind's).
func (s *Service) gather(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, o only) (Inputs, error) {
	in := Inputs{User: p.UserID, May: mayOf(p)}
	var apps, jobs ids
	var err error
	if err = s.gatherPipeline(ctx, tx, p, now, o, &in, &apps, &jobs); err != nil {
		return in, err
	}
	if err = s.gatherPeople(ctx, tx, p, now, o, &in, &apps); err != nil {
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
	for _, id := range lapsingAndQuiet(in) { // whose job each offer is on; each chaser's hiring contact
		if a, ok := in.Apps[id]; ok {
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

// lapsingAndQuiet is the applications of the offers that lapse and of the
// interviews gone quiet.
func lapsingAndQuiet(in Inputs) []string {
	out := make([]string, 0, len(in.Lapsing)+len(in.QuietInterviews))
	for _, o := range in.Lapsing {
		out = append(out, o.ApplicationID)
	}
	for _, iv := range in.QuietInterviews {
		out = append(out, iv.ApplicationID)
	}
	return out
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
// user's own open jobs: new applicants, who sits at Submitted and who waits
// on them.
func (s *Service) gatherPipeline(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, o only, in *Inputs, apps, jobs *ids) error {
	today := Day(now, s.zone)
	var yours []string
	var err error
	if p.Can(api.PermissionPipelineRead) && o.wants(KindNewApplicant, KindNoFeedback) {
		if yours, err = s.src.YourJobs(ctx, tx, p.UserID); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionOffersRead) && o.wants(KindOfferEnds) { // those on the user's jobs or that they made make rows
		if in.Lapsing, err = s.src.LapsingOffers(ctx, tx, today, today.AddDate(0, 0, OfferDays)); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionOffersApprove) && o.wants(KindOfferApproval) {
		if in.ToApprove, err = s.src.OffersToApprove(ctx, tx, p.UserID); err != nil {
			return err
		}
	}
	for _, of := range append(append([]Offer{}, in.Lapsing...), in.ToApprove...) {
		apps.add(of.ApplicationID)
	}
	if p.Can(api.PermissionShortlistsShare) && o.wants(KindClientAnswer, KindClientQuiet) {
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
	if len(yours) > 0 { // on the user's own jobs only (1.196.4: no longer the team's newest too)
		if in.Applicants, err = s.src.NewApplicants(ctx, tx, yours, now.Add(-ApplicantDays*day)); err != nil {
			return err
		}
		if in.Submitted, err = s.src.AtStage(ctx, tx, yours, "submitted", now.Add(-SubmittedDays*day)); err != nil {
			return err
		}
	}
	for _, a := range append(append([]Sitting{}, in.Applicants...), in.Submitted...) {
		apps.add(a.ID)
		jobs.add(a.JobID)
	}
	if p.Can(api.PermissionCandidatesRead) && p.Can(api.PermissionDocumentsRead) && o.wants(KindPossibleMatch) { // as the job's possible candidates are found
		if in.Matches, err = s.src.PossibleMatches(ctx, tx, p.UserID, now.Add(-MatchDays*day)); err != nil {
			return err
		}
		for _, m := range in.Matches {
			jobs.add(m.JobID)
		}
	}
	if p.Can(api.PermissionCandidatesRead) && p.Can(api.PermissionDocumentsRead) && o.wants(KindCallAgain) {
		if in.CallAgain, err = s.src.CallAgain(ctx, tx, p); err != nil {
			return err
		}
		for _, m := range in.CallAgain {
			jobs.add(m.JobID)
		}
	}
	return nil
}

// gatherPeople reads the user's interviews, mentions, tasks, the emails
// waiting for an OK, the lead follow-ups and who is worth pitching.
func (s *Service) gatherPeople(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, o only, in *Inputs, apps *ids) error {
	var err error
	if p.Can(api.PermissionInterviewsRead) && o.wants(KindInterview, KindInterviewQuiet, KindFeedbackDue) {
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
	if p.Can(api.PermissionNotesRead) && o.wants(KindMention) {
		if in.Mentions, err = s.src.Mentions(ctx, tx, p.UserID, now.Add(-MentionDays*day)); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionAutomationsTasksRead) && o.wants(KindTask) {
		if in.Tasks, err = s.src.Tasks(ctx, tx, p.UserID); err != nil {
			return err
		}
		for _, t := range in.Tasks {
			apps.add(t.ApplicationID)
		}
	}
	if p.Can(api.PermissionAutomationsApprove) && o.wants(KindAutomation) { // those the user must approve make rows
		if in.Runs, err = s.src.WaitingForOK(ctx, tx); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionLeadsRead) && o.wants(KindLeadFollowUp) { // the leads the user follows up
		if in.FollowUps, err = s.src.LeadFollowUps(ctx, tx, p); err != nil {
			return err
		}
	}
	if p.Can(api.PermissionLeadsManage) && p.Can(api.PermissionCandidatesRead) && o.wants(KindLeadPitch) { // as candidates are pitched
		in.Pitches, err = s.src.LeadPitches(ctx, tx, p)
	}
	return err
}
