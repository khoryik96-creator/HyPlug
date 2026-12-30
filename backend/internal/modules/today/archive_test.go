package today

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func finished(key, how string, at time.Time) Finished {
	kind, _ := CheckMark(key, Done)
	return Finished{Key: key, Kind: kind, How: how, At: at}
}

func TestATaskTickedOffIsListedOnceHoweverItWasDone(t *testing.T) {
	at := func(h int) time.Time { return now.Add(-time.Duration(h) * time.Hour) }
	marked := []Finished{finished("mention:note_1", Done, at(2)), finished("task:task_here", Done, at(3)), finished("task:task_open", Done, at(4)),
		finished("task:task_gone", Done, at(5)), finished("lead_follow_up:lead_1", Sent, at(6)), finished("lead_follow_up:lead_1", Sent, at(100))}
	ticked := []DoneTask{{ID: "task_there", At: at(1)}, {ID: "task_here", At: at(3)}}
	list := everyOnce(marked, ticked, map[string]bool{"task_open": true})
	got := make([]string, len(list))
	for i, f := range list {
		got[i] = f.Key
	}
	assert.Equal(t, []string{"task:task_there", "mention:note_1", "task:task_here", "task:task_gone", "lead_follow_up:lead_1", "lead_follow_up:lead_1"}, got,
		"newest first; a task done from the list or elsewhere once, not one opened again, one deleted since as well; a lead followed up twice twice")
}

func TestTheArchiveCountsByTheAgencysDaysAndPages(t *testing.T) {
	midnight, _ := DayStart(now, kl)
	var list []Finished
	for i := range 5 { // today, then yesterday from two minutes before midnight there
		list = append(list, finished(fmt.Sprintf("mention:note_%d", i), Done, midnight.Add(time.Duration(2-i)*time.Minute+time.Second)))
	}
	assert.Equal(t, []DayCount{{Day(now, kl), 3}, {Day(now, kl).AddDate(0, 0, -1), 2}}, byDay(list, kl))
	assert.Empty(t, byDay(nil, kl))

	first, next, err := page(list, "", 2)
	require.NoError(t, err)
	assert.Equal(t, list[:2], first)
	// Something finished meanwhile, and one of the first page put back, move nothing on the next.
	moved := append([]Finished{finished("mention:note_new", Done, now)}, list[1:]...)
	second, next, err := page(moved, next, 2)
	require.NoError(t, err)
	assert.Equal(t, list[2:4], second)
	last, next, err := page(moved, next, 2)
	require.NoError(t, err)
	assert.Equal(t, list[4:], last)
	assert.Empty(t, next)
	for _, bad := range []string{"x", "12", "12.Dana Lim", "x.mention:note_1"} {
		_, _, err = page(list, bad, 2)
		assert.Error(t, err, bad)
	}
}

func TestTheArchivesWordsComeFromTheRecordsAsTheyAreNow(t *testing.T) {
	at := time.Date(2026, 12, 18, 2, 0, 0, 0, time.UTC) // 10:00 in Kuala Lumpur
	r := Records{
		Apps:   map[string]Application{"app_1": {CandidateID: "cand_1", CandidateName: "Dana Lim", JobTitle: "Accountant", Company: "Northwind Trading"}},
		People: map[string]Named{"cand_old": {ID: "cand_kept", Name: "Arif Rahman"}},
		Jobs:   map[string]Job{"job_1": {ID: "job_1", Title: "Accountant", Company: "Northwind Trading"}},
		Tasks:  map[string]Task{"task_1": {ID: "task_1", Title: "Call Dana back", ApplicationID: "app_1"}, "task_2": {ID: "task_2", Title: "Plan Q1"}},
		Notes: map[string]Mention{"note_1": {NoteID: "note_1", SubjectType: "candidate", SubjectID: "cand_1", SubjectName: "Dana Lim", AuthorName: "Mei Tan"},
			"note_2": {NoteID: "note_2", ReplyID: "nrep_1", SubjectType: "candidate", SubjectID: "cand_1", SubjectName: "Dana Lim", AuthorName: "Mei Tan"}},
		Automations: map[string]string{"aut_1": "Interview reminder"},
		Leads:       map[string]string{"lead_1": "Accountant · Contoh Logistik"},
	}
	for _, c := range []struct {
		f                 Finished
		label, says, href string
	}{
		{Finished{Key: "offer_ends:off_1", ApplicationID: "app_1"}, "Offer ends", "Dana Lim's offer for Accountant · Northwind Trading", "#/candidates/cand_1"},
		{Finished{Key: "offer_approval:off_1", ApplicationID: "app_1"}, "To approve", "Offer to Dana Lim for Accountant · Northwind Trading", "#/candidates/cand_1"},
		{Finished{Key: "client_answer:ans_1:question", ApplicationID: "app_1"}, "Client answered", "Northwind Trading had a question about Dana Lim for Accountant", "#/candidates/cand_1"},
		{Finished{Key: "client_answer:ans_1:rejected", ApplicationID: "app_1"}, "Client answered", "Northwind Trading rejected Dana Lim for Accountant", "#/candidates/cand_1"},
		{Finished{Key: "new_applicant:app_1", ApplicationID: "app_1"}, "New applicant", "Dana Lim applied for Accountant · Northwind Trading", "#/candidates/cand_1"},
		{Finished{Key: "interview:iv_1", ApplicationID: "app_1", Fact: at}, "Interview", "Dana Lim's interview for Accountant · Northwind Trading · Fri 18 Dec, 10:00 AM", "#/candidates/cand_1"},
		{Finished{Key: "interview_quiet:iv_1", ApplicationID: "app_1", Fact: at}, "No feedback", "Dana Lim's interview for Accountant · Northwind Trading · Fri 18 Dec, 10:00 AM", "#/candidates/cand_1"},
		{Finished{Key: "feedback_due:iv_1", ApplicationID: "app_1"}, "Your feedback", "Your feedback on Dana Lim for Accountant · Northwind Trading", "#/candidates/cand_1"},
		{Finished{Key: "client_quiet:link_1", JobID: "job_1"}, "Client quiet", "Northwind Trading had not answered the Accountant shortlist", "#/jobs/job_1"},
		{Finished{Key: "no_feedback:job_1", JobID: "job_1", Number: 3}, "No feedback", "3 candidates at Submitted with no answer · Accountant · Northwind Trading", "#/jobs/job_1"},
		{Finished{Key: "no_feedback:job_1", JobID: "job_1", ApplicationID: "app_1", Number: 1}, "No feedback", "Dana Lim at Submitted with no answer · Accountant · Northwind Trading", "#/jobs/job_1"},
		{Finished{Key: "no_feedback:job_1", JobID: "job_1"}, "No feedback", "Candidates at Submitted with no answer · Accountant · Northwind Trading", "#/jobs/job_1"},
		{Finished{Key: "possible_match:job_1:1765500000", JobID: "job_1", Number: 2}, "Possible match", "2 possible candidates for Accountant · Northwind Trading", "#/jobs/job_1"},
		{Finished{Key: "call_again:job_1:1765500000", JobID: "job_1", Number: 2}, "Worth a call", "2 people worth a call again for Accountant · Northwind Trading", "#/jobs/job_1?show=call-again"},
		{Finished{Key: "automation_approval:aut_1:job_1", JobID: "job_1", Number: 3}, "To approve", `3 emails from "Interview reminder" · Accountant · Northwind Trading`, "#/automations"},
		{Finished{Key: "mention:note_1"}, "You were mentioned", "Mei Tan tagged you in a note on Dana Lim", "#/candidates/cand_1?tab=activity&note=note_1"},
		{Finished{Key: "mention:note_2"}, "You were mentioned", "Mei Tan tagged you in a reply on Dana Lim", "#/candidates/cand_1?tab=activity&note=note_2&reply=nrep_1"},
		{Finished{Key: "task:task_1"}, "Call back", "Call Dana back · Dana Lim", "#/candidates/cand_1"},
		{Finished{Key: "task:task_2"}, "Task", "Plan Q1", ""},
		{Finished{Key: "lead_follow_up:lead_1"}, "Follow up", "Follow-up on Accountant · Contoh Logistik", "#/leads?lead=lead_1"},
		// The application is gone (merged into another, taken off the job): the candidate and job kept with it.
		{Finished{Key: "new_applicant:app_x", ApplicationID: "app_x", CandidateID: "cand_old", JobID: "job_1"}, "New applicant",
			"Arif Rahman applied for Accountant · Northwind Trading", "#/candidates/cand_kept"},
		{Finished{Key: "offer_approval:off_1", ApplicationID: "app_x", CandidateID: "cand_old", JobID: "job_x"}, "To approve", "Offer to Arif Rahman", "#/candidates/cand_kept"},
	} {
		c.f.Kind, _ = CheckMark(c.f.Key, Done)
		e := describe(c.f, r, kl)
		assert.Equal(t, c.says, text(e.Title))
		assert.Equal(t, c.label, e.Label, c.f.Key)
		assert.Equal(t, c.href, e.Href, c.f.Key)
		assert.False(t, e.Gone, c.f.Key)
	}
}

// Every kind has a plain line for a record deleted, or hidden from them.
func TestWhatIsGoneHasAPlainLineWithoutItsName(t *testing.T) {
	want := map[string]string{KindMention: "A note", KindTask: "A task", KindAutomation: "An automation", KindLeadFollowUp: "A lead",
		KindClientQuiet: "A job", KindNoFeedback: "A job", KindPossibleMatch: "A job", KindCallAgain: "A job", KindLeadPitch: "A lead"}
	require.Len(t, tier, 16)
	for kind := range tier {
		who := want[kind]
		if who == "" {
			who = "A candidate"
		}
		e := describe(Finished{Key: kind + ":x_1:y_1", Kind: kind, How: Done, CandidateID: "cand_1", ApplicationID: "app_1", JobID: "job_1", Number: 2}, Records{}, kl)
		assert.Equal(t, who+" no longer in HyPlug", text(e.Title), kind)
		assert.True(t, e.Gone, kind)
		assert.Empty(t, e.Href, kind)
		assert.NotEmpty(t, e.Label, kind)
	}
	// A task that is still there, its words naming who is not.
	kept := Records{People: map[string]Named{"cand_1": {ID: "cand_1", Name: "Dana Lim"}}, Jobs: map[string]Job{"job_1": {ID: "job_1", Title: "Accountant"}}}
	for name, c := range map[string]struct {
		task Task
		r    Records
		says string
	}{
		"its candidate":                {Task{ApplicationID: "app_1"}, Records{}, "A task about a record no longer in HyPlug"},
		"its application":              {Task{Unlinked: true}, Records{}, "A task about a record no longer in HyPlug"},
		"its application's job":        {Task{Unlinked: true}, Records{People: kept.People}, "A task about a record no longer in HyPlug"},
		"its application alone":        {Task{Unlinked: true}, kept, "Call Dana Lim · Dana Lim"},
		"its note's record":            {Task{NoteID: "note_1", SubjectType: "candidate", SubjectID: "cand_1"}, kept, "A task about a record no longer in HyPlug"},
		"nothing: it was about nobody": {Task{}, Records{}, "Call Dana Lim"},
	} {
		c.task.ID, c.task.Title = "task_1", "Call Dana Lim"
		c.r.Tasks = map[string]Task{"task_1": c.task}
		e := describe(Finished{Key: "task:task_1", Kind: KindTask, How: Done, CandidateID: "cand_1", ApplicationID: "app_1", JobID: "job_1"}, c.r, kl)
		assert.Equal(t, c.says, text(e.Title), name)
		assert.Equal(t, strings.HasPrefix(c.says, "A task"), e.Gone, name)
	}
}
