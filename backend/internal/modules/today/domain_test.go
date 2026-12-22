package today

import (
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
		{Key: "waiting:job_1", Kind: KindWaiting, At: now},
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
		"task:today", "waiting:job_1", "task:later", "interview:next"}, keys(items))
}

func TestMarksHideRowsUntilTheirTime(t *testing.T) {
	past, future := now.Add(-time.Minute), now.Add(time.Hour)
	assert.True(t, Shows(KindNewApplicant, Mark{}, false, now), "no mark")
	assert.False(t, Shows(KindNewApplicant, Mark{Mark: Done}, true, now))
	assert.False(t, Shows(KindClientQuiet, Mark{Mark: Stop}, true, now))
	assert.False(t, Shows(KindNewApplicant, Mark{Mark: Later, Until: &future}, true, now))
	assert.True(t, Shows(KindNewApplicant, Mark{Mark: Later, Until: &past}, true, now), "back once its time came")
	assert.True(t, Shows(KindTask, Mark{Mark: Done}, true, now), "a task listed is open: opened again after Done, it is back")
	assert.False(t, Shows(KindTask, Mark{Mark: Later, Until: &future}, true, now))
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
	_, err = CheckMark("lead_follow_up:lead_1", Done)
	assert.Error(t, err, "a lead's follow-up keeps its own buttons")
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
	assert.Equal(t, []string{Later, Stop}, link.Choices)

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
	assert.Equal(t, []string{Later}, taskRows(in, now, kl)[0].Choices, "who may not tick tasks off only puts them off")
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
			{ID: "off_1", ApplicationID: "appl_1", Due: today.AddDate(0, 0, 1), At: &sent, By: []string{"usr_boss"}},
			{ID: "off_2", ApplicationID: "appl_2", Due: today, By: []string{"usr_boss", "usr_me"}},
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
	assert.Equal(t, "Wei Jie's offer for Auditor ends today", text(rows[1].Title), "on their boss's job, theirs")

	in.User = "usr_boss"
	assert.Len(t, offerRows(in, now, kl), 4, "the boss's: on their job or theirs, wherever")
	in.User = ""
	assert.Empty(t, offerRows(in, now, kl), "nobody's list holds a job of nobody's")
}

// Who waits on the user's jobs: Submitted has its own row, with a chaser.
func TestWaitingLeavesSubmittedToItsChaserRow(t *testing.T) {
	in := Inputs{
		Waiting: []JobWaiting{
			{JobID: "job_1", InStage: map[string]int{"screening": 1, "submitted": 2}},
			{JobID: "job_2", InStage: map[string]int{"applied": 3, "interview": 1}},
			{JobID: "job_only_submitted", InStage: map[string]int{"submitted": 1}},
		},
		Jobs: map[string]Job{
			"job_1":              {ID: "job_1", Title: "Finance Manager", Company: "Maju Foods"},
			"job_2":              {ID: "job_2", Title: "Auditor", Company: "Maybank"},
			"job_only_submitted": {ID: "job_only_submitted", Title: "Clerk"},
		},
	}
	rows := waitingRows(in, now)
	require.Len(t, rows, 2, "a job with only Submitted waiting has its no_feedback row instead")
	assert.Equal(t, "4 candidates waiting over 7 days on Auditor · Maybank", text(rows[0].Title), "most waiting first")
	assert.Equal(t, "Applied 3, Interview 1", rows[0].Why)
	assert.Equal(t, "Screening 1", rows[1].Why)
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
