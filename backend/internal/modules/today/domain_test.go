package today

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var kl = time.FixedZone("MYT", 8*3600)

// Friday 11 Dec 2026, 10:00 in Kuala Lumpur.
var now = time.Date(2026, 12, 11, 10, 0, 0, 0, kl)

func keys(items []Item) []string {
	out := make([]string, len(items))
	for i, it := range items {
		out[i] = it.Key
	}
	return out
}

func TestRankPutsTheUrgentFirstAndLaterDaysLast(t *testing.T) {
	today := Day(now, kl)
	tomorrow := today.AddDate(0, 0, 1)
	items := []Item{
		{Key: "lead_pitch:client", Kind: KindLeadPitch, At: now.Add(-48 * time.Hour)},
		{Key: "lead_pitch:new", Kind: KindLeadPitch, At: now},
		{Key: "call_again:job_2", Kind: KindCallAgain, At: now.Add(-time.Hour)},
		{Key: "possible_match:job_1", Kind: KindPossibleMatch, At: now},
		{Key: "call_again:job_1", Kind: KindCallAgain, At: now},
		{Key: "task:later", Kind: KindTask, At: tomorrow, Due: &tomorrow},
		{Key: "interview:next", Kind: KindInterview, At: now.AddDate(0, 0, 2)},
		{Key: "task:today", Kind: KindTask, At: today, Due: &today},
		{Key: "new_applicant:old", Kind: KindNewApplicant, At: now.Add(-48 * time.Hour)},
		{Key: "interview:today", Kind: KindInterview, At: now.Add(4 * time.Hour)},
		{Key: "new_applicant:new", Kind: KindNewApplicant, At: now.Add(-time.Hour)},
		{Key: "offer_ends:o1", Kind: KindOfferEnds, At: now.Add(-72 * time.Hour)},
		{Key: "client_quiet:l1", Kind: KindClientQuiet, At: now.Add(-96 * time.Hour)},
	}
	Rank(items, today, kl)
	assert.Equal(t, []string{"offer_ends:o1", "new_applicant:new", "new_applicant:old", "interview:today", "client_quiet:l1",
		"task:today", "possible_match:job_1", "call_again:job_1", "call_again:job_2", "lead_pitch:client", "lead_pitch:new", // clients first, as made
		"task:later", "interview:next"}, keys(items))
}

// People worth a call again are told of for three jobs at a time, and those
// worth pitching to three companies: with one done, the next comes.
func TestPeopleToCallAndToPitchComeAFewAtATime(t *testing.T) {
	items := []Item{{Key: "task:t1", Kind: KindTask}, {Key: "call_again:1", Kind: KindCallAgain}, {Key: "call_again:2", Kind: KindCallAgain},
		{Key: "possible_match:1", Kind: KindPossibleMatch}, {Key: "call_again:3", Kind: KindCallAgain}, {Key: "call_again:4", Kind: KindCallAgain}, {Key: "task:later", Kind: KindTask}}
	assert.Equal(t, []string{"task:t1", "call_again:1", "call_again:2", "possible_match:1", "call_again:3", "task:later"}, keys(fewAtOnce(slices.Clone(items))))
	assert.Equal(t, []string{"task:t1", "call_again:2", "possible_match:1", "call_again:3", "call_again:4", "task:later"},
		keys(fewAtOnce(slices.Delete(slices.Clone(items), 1, 2))), "the first is done")
	pitches := []Item{{Key: "call_again:1", Kind: KindCallAgain}, {Key: "lead_pitch:1", Kind: KindLeadPitch}, {Key: "lead_pitch:2", Kind: KindLeadPitch},
		{Key: "lead_pitch:3", Kind: KindLeadPitch}, {Key: "lead_pitch:4", Kind: KindLeadPitch}}
	assert.Equal(t, []string{"call_again:1", "lead_pitch:1", "lead_pitch:2", "lead_pitch:3"}, keys(fewAtOnce(pitches)), "each kind on its own")

	ads := []Item{{Key: "lead_pitch:a1", Kind: KindLeadPitch, Of: "northwind"}, {Key: "lead_pitch:a2", Kind: KindLeadPitch, Of: "northwind"},
		{Key: "lead_pitch:b1", Kind: KindLeadPitch, Of: "maju foods"}, {Key: "lead_pitch:c1", Kind: KindLeadPitch}, {Key: "lead_pitch:c2", Kind: KindLeadPitch}}
	assert.Equal(t, []string{"lead_pitch:a1", "lead_pitch:b1", "lead_pitch:c1"}, keys(fewAtOnce(slices.Clone(ads))), "one ad of a company at a time")
	assert.Equal(t, []string{"lead_pitch:a2", "lead_pitch:b1", "lead_pitch:c1"}, keys(fewAtOnce(slices.Clone(ads[1:]))), "the first is done: its next ad")
}

func TestLaterTimes(t *testing.T) {
	at := func(when string) time.Time {
		got, err := LaterUntil(when, now, kl)
		require.NoError(t, err)
		return got.In(kl)
	}
	assert.Equal(t, now.Add(3*time.Hour), at(LaterToday))
	assert.Equal(t, time.Date(2026, 12, 12, 8, 0, 0, 0, kl), at(Tomorrow))
	assert.Equal(t, at(Tomorrow), at(""), "tomorrow when not said")
	assert.Equal(t, time.Date(2026, 12, 14, 8, 0, 0, 0, kl), at(NextWeek), "next Monday morning")
	monday := time.Date(2026, 12, 14, 9, 0, 0, 0, kl)
	got, err := LaterUntil(NextWeek, monday, kl)
	require.NoError(t, err)
	assert.Equal(t, time.Date(2026, 12, 21, 8, 0, 0, 0, kl), got.In(kl), "on a Monday: the next one")
	_, err = LaterUntil("someday", now, kl)
	assert.Error(t, err)
}

func TestCheckMark(t *testing.T) {
	kind, err := CheckMark("task:task_1", Done)
	require.NoError(t, err)
	assert.Equal(t, KindTask, kind)
	_, err = CheckMark("client_quiet:shl_1", Stop)
	assert.NoError(t, err)
	_, err = CheckMark("new_applicant:appl_1", Stop)
	assert.Error(t, err, "only chasers stop")
	for kind := range tier {
		_, err = CheckMark(kind+":x_1", Done)
		assert.NoError(t, err, "%s: Done is on every row", kind)
	}
	_, err = CheckMark("waiting:job_1", Done)
	assert.Error(t, err, "a kind no longer on the list")
	_, err = CheckMark("lead_follow_up:lead_1", Later)
	assert.Error(t, err, "a lead's Later and Stop are its own")
	_, err = CheckMark("new_applicant:appl_1", NotAFit)
	assert.NoError(t, err)
	_, err = CheckMark("task:task_1", NotAFit)
	assert.Error(t, err, "only an applicant")
	_, err = CheckMark("nonsense:x", Done)
	assert.Error(t, err)
	_, err = CheckMark("task:Nurul Huda", Done)
	assert.Error(t, err, "ids only, never names")
	_, err = CheckMark("task:task_1", "snooze")
	assert.Error(t, err)
}

func TestAgo(t *testing.T) {
	assert.Equal(t, "just now", Ago(now.Add(-10*time.Second), now, kl))
	assert.Equal(t, "35 minutes ago", Ago(now.Add(-35*time.Minute), now, kl))
	assert.Equal(t, "2 hours ago", Ago(now.Add(-2*time.Hour), now, kl))
	assert.Equal(t, "yesterday", Ago(now.Add(-20*time.Hour), now, kl))
	assert.Equal(t, "4 days ago", Ago(now.AddDate(0, 0, -4), now, kl))
}

func TestClientAnswersOnlyUntilActedOn(t *testing.T) {
	answered := now.Add(-time.Hour)
	in := Inputs{
		Answers: []Answer{
			{ID: "a1", ApplicationID: "appl_1", Decision: "approved", Comment: "Can he\nstart in January?", At: answered},
			{ID: "a2", ApplicationID: "appl_2", Decision: "approved", At: answered},
			{ID: "a3", ApplicationID: "appl_3", Decision: "rejected", At: answered},
		},
		Apps: map[string]Application{
			"appl_1": {ID: "appl_1", CandidateName: "Farid Hassan", FirstName: "Farid", Company: "Maju Foods", JobTitle: "Finance Manager", StageChangedAt: answered},
			"appl_2": {ID: "appl_2", CandidateName: "Aina", StageChangedAt: answered},
			"appl_3": {ID: "appl_3", CandidateName: "Wei", StageChangedAt: answered.Add(time.Hour)},
		},
		Arranged: map[string]time.Time{"appl_2": answered.Add(time.Minute)},
	}
	rows := answerRows(in, now, kl)
	require.Len(t, rows, 1, "an interview arranged since, or a move since, is acting on it")
	assert.Equal(t, "Tell Farid", rows[0].Action.Label)
	assert.Equal(t, `1 hour ago · "Can he start in January?"`, rows[0].Why)
	assert.Equal(t, "Maju Foods approved Farid Hassan for Finance Manager on the shortlist link", text(rows[0].Title))
	require.NotNil(t, rows[0].Draft, "Tell Farid: a message drafted to start from")
	assert.Equal(t, "Good news about the Finance Manager role", rows[0].Draft.Subject)
	assert.True(t, strings.HasPrefix(rows[0].Draft.Body, "Hi Farid,\n\nGood news: Maju Foods would like to meet you"), rows[0].Draft.Body)

	in.Answers[0].Decision = "rejected"
	assert.Equal(t, "An update on the Finance Manager role", answerRows(in, now, kl)[0].Draft.Subject, "turned down: told kindly")

	in.Answers[0].Decision = "question"
	rows = answerRows(in, now, kl)
	assert.Equal(t, "Maju Foods has a question about Farid Hassan for Finance Manager on the shortlist link", text(rows[0].Title))
	assert.Nil(t, rows[0].Draft, "a question: nothing to tell the candidate yet")
	assert.Equal(t, "open", rows[0].Action.Kind)

	asked := rows[0].Key
	in.Answers[0].Decision = "approved"
	assert.NotEqual(t, asked, answerRows(in, now, kl)[0].Key, "a Done on the question does not hide the approval that follows")

	in.Answers[0].Decision = ""
	assert.Empty(t, answerRows(in, now, kl), "an answer the client took back is no row")
	in.Answers[0].Decision = "rejected"

	in.Apps["appl_1"] = Application{ID: "appl_1", CandidateID: "cand_1", CandidateName: "Farid Hassan", FirstName: "Farid", StageChangedAt: answered}
	in.NoContact = map[string]bool{"cand_1": true}
	rows = answerRows(in, now, kl)
	assert.Nil(t, rows[0].Draft, "who withdrew consent is not told")
	assert.Equal(t, Action{Kind: "open", Label: "Open", Href: "#/candidates/cand_1"}, rows[0].Action)
	assert.Contains(t, rows[0].Why, "Not to be contacted")
}

func text(parts []Text) string {
	var b strings.Builder
	for _, p := range parts {
		b.WriteString(p.Text)
	}
	return b.String()
}

func TestChasersAreDraftsToTheClientNamingTheJobAndHowMany(t *testing.T) {
	in := Inputs{
		Submitted: []Sitting{
			{ID: "appl_1", JobID: "job_1", Since: now.AddDate(0, 0, -9)},
			{ID: "appl_2", JobID: "job_1", Since: now.AddDate(0, 0, -8)},
		},
		Links: []Link{{ID: "shl_1", JobID: "job_1", ContactID: "cont_1", OpenedAt: now.AddDate(0, 0, -4), Waiting: 3}},
		Apps: map[string]Application{
			"appl_1": {ID: "appl_1", Stage: "submitted", CandidateID: "can_1", CandidateName: "Daniel Ong", JobID: "job_1"},
			"appl_2": {ID: "appl_2", Stage: "submitted", CandidateID: "can_2", CandidateName: "Siti Aminah", JobID: "job_1"},
		},
		Jobs:     map[string]Job{"job_1": {ID: "job_1", Title: "HR Executive", Company: "Petronas Dagangan", ContactID: "cont_2"}},
		Contacts: map[string]Contact{"cont_1": {ID: "cont_1", Name: "Kenji Lim", Email: "kenji@example.test"}, "cont_2": {ID: "cont_2", Name: "Aminah Yusof"}},
	}
	rows := quietRows(in, now, kl)
	require.Len(t, rows, 2)
	link, sub := rows[0], rows[1]
	assert.Equal(t, "client_quiet:shl_1", link.Key)
	assert.Equal(t, "Kenji Lim (Petronas Dagangan) opened the HR Executive shortlist 4 days ago and hasn't answered", text(link.Title))
	assert.Equal(t, "3 candidates waiting on that link", link.Why)
	require.NotNil(t, link.Draft)
	assert.Equal(t, "kenji@example.test", link.Draft.To, "to who the link was emailed to")
	assert.True(t, strings.HasPrefix(link.Draft.Body, "Hi Kenji,\n\n"), link.Draft.Body)
	assert.Contains(t, link.Draft.Body, "3 profiles I shared for the HR Executive role")
	assert.Equal(t, []string{Done, Later, Stop}, link.Choices)

	assert.Equal(t, "no_feedback:job_1", sub.Key)
	assert.Equal(t, "2 candidates have been at Submitted for 7+ days · HR Executive · Petronas Dagangan", text(sub.Title))
	assert.Equal(t, "Daniel Ong (9 days), Siti Aminah (8 days)", sub.Why)
	assert.Equal(t, []string{"can_1", "can_2"}, sub.People, "who it names, so Bola can take their names out (1.215.0)")
	assert.Equal(t, "cont_2", sub.Draft.ContactID, "the job's hiring contact")
	assert.Contains(t, sub.Draft.Body, "the 2 candidates I submitted for the HR Executive role")
	for _, d := range []*Draft{link.Draft, sub.Draft} {
		assert.NotContains(t, d.Body+d.Subject, "Daniel", "a blind CV's candidate is never named to the client")
		assert.NotContains(t, d.Body+d.Subject, "Siti")
	}
}

func TestInterviewWithNoFeedbackIsChasedOnlyWhileAtInterview(t *testing.T) {
	ended := now.AddDate(0, 0, -3)
	in := Inputs{
		QuietInterviews: []Interview{
			{ID: "intv_1", ApplicationID: "appl_1", Title: "1st interview", StartsAt: ended.Add(-time.Hour), EndsAt: ended},
			{ID: "intv_2", ApplicationID: "appl_2", Title: "1st interview", EndsAt: ended},
			{ID: "intv_3", ApplicationID: "appl_3", Title: "1st interview", EndsAt: ended},
		},
		FeedbackDue: []Interview{{ID: "intv_3", ApplicationID: "appl_3"}},
		Apps: map[string]Application{
			"appl_1": {ID: "appl_1", Stage: "interview", CandidateName: "Priya Nair", JobTitle: "Data Analyst", Company: "Sunway Group", JobID: "job_1"},
			"appl_2": {ID: "appl_2", Stage: "rejected", CandidateName: "Wei"},
			"appl_3": {ID: "appl_3", Stage: "interview", CandidateName: "Aina"},
		},
	}
	rows := heldRows(in, now, kl)
	require.Len(t, rows, 1, "not once closed, nor while the user owes their own feedback")
	assert.Equal(t, "Priya Nair's 1st interview with Sunway Group was 3 days ago and no feedback is recorded", text(rows[0].Title))
	assert.True(t, strings.HasPrefix(rows[0].Draft.Body, "Hi,\n\n"), "no contact known: no name")
	assert.Equal(t, "Data Analyst: feedback on Priya Nair's interview", rows[0].Draft.Subject)
}

func TestTasksAndTheirButtons(t *testing.T) {
	today := Day(now, kl)
	in := Inputs{
		Tasks: []Task{
			{ID: "task_1", Title: "Call Ahmad back", DueOn: today, ApplicationID: "appl_1"},
			{ID: "task_2", Title: "Plan next week", DueOn: today.AddDate(0, 0, 3)},
			{ID: "task_3", Title: "Check references", DueOn: today.AddDate(0, 0, -2), NoteID: "note_1", SubjectType: "contact",
				SubjectID: "cont_1", SubjectName: "Mei Tan"},
			{ID: "task_4", Title: "Reminder: Call back about the offer", DueOn: today, NoteID: "note_2", SubjectType: "candidate",
				SubjectID: "cand_2", SubjectName: "Siti Aminah"},
			{ID: "task_6", Title: "Reminder: 15:00 Call about the offer", DueOn: today, NoteID: "note_4", SubjectType: "candidate",
				SubjectID: "cand_2", SubjectName: "Siti Aminah"},
			{ID: "task_5", Title: "Reminder: Recall the CV sent", DueOn: today, NoteID: "note_3", SubjectType: "candidate",
				SubjectID: "cand_2", SubjectName: "Siti Aminah"},
		},
		Apps: map[string]Application{"appl_1": {ID: "appl_1", CandidateID: "cand_1", CandidateName: "Ahmad Faizal"}},
		May:  May{TickTasks: true},
	}
	rows := taskRows(in, now, kl)
	require.Len(t, rows, 6)
	assert.Equal(t, "Call back", rows[0].Label)
	assert.Equal(t, Action{Kind: "call", Label: "Call", Href: "#/candidates/cand_1"}, rows[0].Action)
	assert.Equal(t, "Due today", rows[0].Why)
	assert.Equal(t, Action{Kind: "done", Label: "Done", Href: "#/"}, rows[1].Action, "nothing to open")
	assert.Equal(t, "Reminder", rows[2].Label)
	assert.Equal(t, "#/contacts/cont_1?tab=activity&note=note_1", rows[2].Action.Href)
	assert.Equal(t, "Overdue, due Wed 9 Dec", rows[2].Why)
	assert.Equal(t, "cont_1", rows[2].Refs.ContactID, "the record it is on: whose numbers a Call back copies")
	assert.Equal(t, []string{Done, Later}, rows[0].Choices)
	assert.Equal(t, "Call back", rows[3].Label, "a note's reminder to call back too")
	assert.Equal(t, Action{Kind: "call", Label: "Call", Href: "#/candidates/cand_2?tab=activity&note=note_2"}, rows[3].Action)
	assert.Equal(t, "Call back", rows[4].Label, "with a time of day before it (Bola's reminder at 3pm) too")
	assert.Equal(t, "Reminder", rows[5].Label, "a word that only has call in it is not a call back")

	in.May.TickTasks = false
	readOnly := taskRows(in, now, kl)[0]
	assert.Equal(t, []string{Done, Later}, readOnly.Choices, "Done is on every row")
	assert.Equal(t, "Off your list. The task stays open.", readOnly.DoneSays, "who may not tick tasks off only takes it off their list")
}

// An offer about to lapse is the user's (1.196.4) when it is on a job they
// own, or they made it, asked for its approval or sent it as its approver:
// not every offer they may see, as Needs you today listed them.
func TestOffersLapsingOnlyOnTheUsersJobsOrThatTheySent(t *testing.T) {
	today := Day(now, kl)
	sent := now.AddDate(0, 0, -5)
	in := Inputs{
		User: "usr_me",
		Lapsing: []Offer{
			{ID: "off_1", ApplicationID: "appl_1", Due: today.AddDate(0, 0, 1), Made: sent.AddDate(0, 0, -2), At: &sent, By: []string{"usr_boss"}},
			{ID: "off_2", ApplicationID: "appl_2", Due: today, Made: now.AddDate(0, 0, -3), By: []string{"usr_boss", "usr_me"}},
			{ID: "off_3", ApplicationID: "appl_3", Due: today.AddDate(0, 0, 3), By: []string{"usr_me"}},
			{ID: "off_4", ApplicationID: "appl_hidden", Due: today, By: []string{"usr_me"}},
			{ID: "off_5", ApplicationID: "appl_5", Due: today, By: []string{"usr_boss"}},
			{ID: "off_6", ApplicationID: "appl_6", Due: today, By: []string{"usr_boss"}},
		},
		Apps: map[string]Application{
			"appl_1": {ID: "appl_1", JobID: "job_mine", CandidateName: "Nurul Huda", FirstName: "Nurul", JobTitle: "Finance Manager", Company: "Maju Foods"},
			"appl_2": {ID: "appl_2", JobID: "job_boss", CandidateName: "Wei Jie", FirstName: "Wei", JobTitle: "Auditor"},
			"appl_3": {ID: "appl_3", JobID: "job_mine", CandidateName: "Aina"},
			"appl_5": {ID: "appl_5", JobID: "job_boss", CandidateName: "Farid Hassan"},
			"appl_6": {ID: "appl_6", JobID: "job_nobody", CandidateName: "Siti Aminah"},
		},
		Jobs: map[string]Job{
			"job_mine": {ID: "job_mine", OwnerID: "usr_me"}, "job_boss": {ID: "job_boss", OwnerID: "usr_boss"}, "job_nobody": {ID: "job_nobody"},
		},
	}
	rows := offerRows(in, now, kl)
	require.Len(t, rows, 2, "lapsing in 3 days, on an application the user does not see, or someone else's: not listed")
	assert.Equal(t, "Nurul Huda's offer for Finance Manager · Maju Foods ends tomorrow", text(rows[0].Title), "on their job, sent by their boss")
	assert.Equal(t, "Sent 5 days ago, no answer yet", rows[0].Why)
	assert.Equal(t, "Call Nurul", rows[0].Action.Label)
	assert.Equal(t, sent, rows[0].At)
	assert.Equal(t, "Wei Jie's offer for Auditor ends today", text(rows[1].Title), "on their boss's job, theirs")
	assert.Equal(t, "Offer made 3 days ago", rows[1].Why, "never marked as sent: nothing says it was")
	assert.Equal(t, now.AddDate(0, 0, -3), rows[1].At)

	in.User = "usr_boss"
	assert.Len(t, offerRows(in, now, kl), 4, "the boss's: on their job or theirs, wherever")
	in.User = ""
	assert.Empty(t, offerRows(in, now, kl), "nobody's list holds a job of nobody's")
}

// Nobody marks an offer accepted: once the candidate is placed or out of the
// running, or the job has ended, its Answer by day is nobody's to chase.
func TestOffersLapsingOnlyWhileThereIsSomethingToChase(t *testing.T) {
	in := Inputs{User: "usr_me", Apps: map[string]Application{}, Jobs: map[string]Job{
		"job_open": {ID: "job_open", OwnerID: "usr_me"}, "job_ended": {ID: "job_ended", OwnerID: "usr_me", Ended: true}}}
	add := func(id, stage, job string) {
		in.Lapsing = append(in.Lapsing, Offer{ID: id, ApplicationID: id, Due: Day(now, kl), Made: now})
		in.Apps[id] = Application{ID: id, Stage: stage, JobID: job, CandidateName: "Mei Tan", FirstName: "Mei"}
	}
	for _, stage := range []string{"interview", "offer", "placed", "rejected", "withdrawn"} { // interview: moved back by hand
		add(stage, stage, "job_open")
	}
	add("ended", "offer", "job_ended")
	assert.Equal(t, []string{"offer_ends:interview", "offer_ends:offer"}, keys(offerRows(in, now, kl)))
}

// The emails waiting for an OK are the user's to approve when they must
// give it, or when nobody narrower may (every approver's then).
func TestEmailsWaitForTheOKOfWhoMustGiveIt(t *testing.T) {
	at := now.Add(-time.Hour)
	in := Inputs{User: "usr_me", Runs: []AutomationRun{
		{AutomationID: "aut_1", Automation: "Application received", JobID: "job_mine", JobTitle: "Clerk", Approver: "usr_me", At: at},
		{AutomationID: "aut_1", Automation: "Application received", JobID: "job_mine", JobTitle: "Clerk", Approver: "usr_me", At: at},
		{AutomationID: "aut_1", Automation: "Application received", JobID: "job_boss", JobTitle: "Driver", Approver: "usr_boss", At: at},
		{AutomationID: "aut_1", Automation: "Application received", JobID: "job_nobody", JobTitle: "Cook", At: at},
	}}
	rows := runRows(in)
	require.Len(t, rows, 2)
	assert.Equal(t, `2 emails from "Application received" wait for your OK`, text(rows[0].Title))
	assert.Equal(t, "Clerk", rows[0].Why)
	assert.Equal(t, "Cook", rows[1].Why, "nobody narrower may approve it: every approver's")
}

func TestALeadsDoneIsItsFollowUpSentForWhoManagesLeads(t *testing.T) {
	in := Inputs{FollowUps: []FollowUp{{LeadID: "lead_1", CompanyName: "Contoh Logistik", Title: "Accountant", Version: 3, Due: Day(now, kl)}}}
	reads := followUpRows(in, now, kl)[0]
	assert.Equal(t, []string{Done}, reads.Choices, "who only reads leads: off their own list")
	assert.Equal(t, "Off your list. The follow-up to Contoh Logistik is still due.", reads.DoneSays)
	in.May.FollowLeads = true
	manages := followUpRows(in, now, kl)[0]
	assert.Equal(t, []string{Done, Later, Stop}, manages.Choices)
	assert.Equal(t, "The follow-up to Contoh Logistik counts as sent.", manages.DoneSays)
}
