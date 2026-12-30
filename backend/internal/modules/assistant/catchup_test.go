package assistant

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

func TestWhatCatchMeUpReadIsSaidInWords(t *testing.T) {
	assert.Equal(t, "nothing", ReadText(Counts{}))
	assert.Equal(t, "6 notes, 2 calls, 1 interview, 4 stage moves", ReadText(Counts{Notes: 6, Calls: 2, Interviews: 1, StageMoves: 4}))
	assert.Equal(t, "1 note, 1 client comment, 2 open tasks", ReadText(Counts{Notes: 1, ClientComments: 1, Tasks: 2}))
	assert.Equal(t, "1 call, 2 replies", ReadText(Counts{Calls: 1, Replies: 2}))
	c := CountsOf(History{Notes: []HistoryNote{{Kind: "screening"}, {Kind: "general"}, {Kind: "bd_call"}, {Kind: "whatsapp"}}, Replies: []HistoryReply{{NoteKind: "call"}}})
	assert.Equal(t, Counts{Notes: 2, Calls: 2, Replies: 1}, c, "calls and meetings apart from notes, and a reply is neither")
}

func TestCatchMeUpReadsTheNewestOfEachKindUpToItsLimit(t *testing.T) {
	notes := make([]HistoryNote, 30)
	for i := range notes {
		notes[i] = HistoryNote{Kind: "general", Body: "n", At: time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Add(-time.Duration(i) * time.Hour)}
	}
	replies := make([]HistoryReply, 30)
	for i := range replies {
		replies[i] = HistoryReply{NoteKind: "general", Body: "r", At: notes[i].At}
	}
	got := Capped(History{Notes: notes, Replies: replies})
	require.Len(t, got.Notes, maxCatchUpNotes)
	assert.Equal(t, notes[0], got.Notes[0], "the newest kept")
	require.Len(t, got.Replies, maxCatchUpReplies)
	assert.Equal(t, replies[0], got.Replies[0])
}

// What colleagues replied under the notes is read as that: no contact with
// anyone, and nothing the AI may not see.
func TestCatchMeUpReadsRepliesApartFromTheNotes(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	h := History{
		Notes: []HistoryNote{{Kind: "call", Body: "Keen.", At: now.Add(-48 * time.Hour)}},
		Replies: []HistoryReply{
			{NoteKind: "call", Body: "Siti said yes.\nReach her on 012-345 6789, wants 9000.", At: now.Add(-time.Hour)},
			{NoteKind: "general", Body: "Send her two more jobs.", At: now.Add(-24 * time.Hour)},
		},
	}
	p := PlainCatchUp(h, now.AddDate(0, 0, -CatchUpDays), now, zone)
	assert.Equal(t, "1 call, 2 replies", p.ReadText)
	assert.Equal(t, h.Notes[0].At, p.LastContact.At, "the call, not the reply under it")

	sections := CatchUpSections(Section{Title: "Candidate profile", Text: "x"}, h, redact.IdentityOf("Siti Aisyah", "", ""), now, zone)
	var under string
	for _, s := range sections {
		if s.Title == "What colleagues replied under its notes (newest first)" {
			under = s.Text
		}
	}
	assert.Equal(t, "- 13 Dec 2026, under: Call\n  the candidate said yes.\n  Reach her on [phone removed], wants [number].\n"+
		"- 12 Dec 2026, under: Note\n  Send her two more jobs.", under)
	for _, s := range CatchUpSections(Section{Title: "Candidate profile", Text: "x"}, History{}, redact.Identity{}, now, zone) {
		assert.NotContains(t, s.Title, "replied", "said only when there are any")
	}
}

var zone = time.FixedZone("MYT", 8*3600)

func TestCatchMeUpWithoutTheAIFillsItsPartsFromTheData(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	submitted := "submitted"
	h := History{
		Notes: []HistoryNote{{Kind: "screening", Body: "Expects RM 8,000", At: now.Add(-48 * time.Hour)}, {Kind: "general", Body: "Old", At: now.Add(-240 * time.Hour)}},
		Moves: []HistoryMove{
			{OnJob: OnJob{ApplicationID: "appl_1", JobTitle: "Finance Manager"}, From: &submitted, To: "interview", At: now.Add(-24 * time.Hour)},
			{OnJob: OnJob{ApplicationID: "appl_1", JobTitle: "Finance Manager"}, To: "submitted", At: now.Add(-72 * time.Hour)},
			{OnJob: OnJob{ApplicationID: "appl_2", JobTitle: "Auditor"}, To: "applied", At: now.Add(-96 * time.Hour)},
		},
		Interviews: []HistoryInterview{
			{Title: "Second", StartsAt: now.Add(96 * time.Hour), Status: "scheduled"},
			{Title: "First", StartsAt: now.Add(24 * time.Hour), Status: "scheduled", Feedback: []HistoryFeedback{{Recommendation: "yes"}}},
			{Title: "Screen", StartsAt: now.Add(-24 * time.Hour), Status: "completed"},
		},
		ClientAnswers: []HistoryClientAnswer{{Decision: "approved", Comment: "Call me on 019-888 7777", At: now}},
		Tasks: []HistoryTask{
			{Title: "Chase the client", DueOn: time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)},
			{Title: "Prepare the candidate", DueOn: time.Date(2026, 12, 13, 0, 0, 0, 0, time.UTC)},
		},
	}
	p := PlainCatchUp(h, now.AddDate(0, 0, -CatchUpDays), now, zone)
	assert.Equal(t, "1 note, 1 call, 3 interviews, 3 stage moves, 1 client comment, 2 open tasks", p.ReadText)
	require.Len(t, p.Moves, 2, "the latest move of each application")
	assert.Equal(t, "interview", p.Moves[0].To)
	assert.Equal(t, "Auditor", p.Moves[1].JobTitle)
	require.NotNil(t, p.LastContact)
	assert.Equal(t, HistoryNote{Kind: "screening", At: h.Notes[0].At}, *p.LastContact, "when and what kind, never its words")
	require.NotNil(t, p.NextInterview)
	assert.Equal(t, "First", p.NextInterview.Title, "the soonest to come")
	assert.Empty(t, p.NextInterview.Feedback)
	require.Len(t, p.ClientAnswers, 1)
	assert.Empty(t, p.ClientAnswers[0].Comment, "the plain catch-up shows no comment")
	require.Len(t, p.Tasks, 2)
	assert.True(t, p.Tasks[0].Overdue, "due yesterday")
	assert.False(t, p.Tasks[1].Overdue, "due today")
}

func TestTheAISeesNoContactDetailsNamesSalaryOrNumbersInACatchUp(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	comments := "Strong yes. Siti wants RM 9,500, reach her on 012-345 6789."
	h := History{
		Notes: []HistoryNote{{Kind: "call", At: now.Add(-time.Hour), Body: "Siti Aisyah (siti@mail.test, +60 12-345 6789) is keen.\n" +
			"Expected salary: 9000\nIC 900101-14-5678, passport A12345678. Asks for lapan ribu. Notice two months."}},
		Moves:         []HistoryMove{{OnJob: OnJob{ApplicationID: "appl_1", CandidateID: "cand_1", JobTitle: "Finance Manager", CompanyName: "Maju Bhd"}, To: "submitted", At: now.Add(-2 * time.Hour)}},
		Interviews:    []HistoryInterview{{OnJob: OnJob{ApplicationID: "appl_1"}, Title: "First interview", StartsAt: now.Add(-time.Hour), Status: "completed", Feedback: []HistoryFeedback{{Recommendation: "strong_yes", Comments: &comments, At: now}}}},
		ClientAnswers: []HistoryClientAnswer{{OnJob: OnJob{ApplicationID: "appl_1"}, Decision: "rejected", Comment: "Too dear at 12k; call 019-888 7777", At: now}},
		Tasks:         []HistoryTask{{Title: "Reminder: call Siti back", DueOn: time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC)}},
	}
	person := redact.IdentityOf("Siti Aisyah", "siti@mail.test", "+60 12-345 6789")
	sections := CatchUpSections(Section{Title: "Candidate profile", Text: "Current title: Accountant"}, h, person, now, zone)
	raw, err := json.Marshal(sections)
	require.NoError(t, err)
	sent := string(raw)
	for _, leak := range []string{"Siti", "Aisyah", "siti@mail.test", "345 6789", "9000", "9,500", "900101", "5678", "12345678", "lapan ribu", "12k", "888 7777"} {
		assert.NotContains(t, sent, leak)
	}
	for _, kept := range []string{"is keen", "Notice two months", "13 Dec 2026", "Call:", "the candidate for Finance Manager at Maju Bhd was added at Submitted to the client",
		"Feedback (13 Dec 2026): strong yes", "the client turned down", "(due 10 Dec 2026, overdue)", "[number]"} {
		assert.Contains(t, sent, kept)
	}
	titles := []string{}
	for _, s := range sections {
		titles = append(titles, s.Title)
	}
	assert.Equal(t, []string{"Candidate profile", "Today", "Stage moves (newest first)", "Notes and calls (newest first; sensitive ones are never included)",
		"Interviews (latest first, those to come included)", "The client's answers on shortlist links (newest first)",
		"The recruiter's open tasks and reminders on it (soonest first)"}, titles)
}

func TestOnAJobTheCandidatesAreNumberedNotNamed(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	h := History{
		Notes: []HistoryNote{{Kind: "client_meeting", At: now, Body: "The client prefers Nurul Huda over Farid."}},
		Moves: []HistoryMove{
			{OnJob: OnJob{ApplicationID: "a1", CandidateID: "c1", CandidateName: "Farid Hassan"}, To: "interview", At: now},
			{OnJob: OnJob{ApplicationID: "a2", CandidateID: "c2", CandidateName: "Nurul Huda"}, To: "submitted", At: now.Add(-time.Hour)},
		},
		People: []Person{{ID: "c1", Name: "Farid Hassan"}, {ID: "c2", Name: "Nurul Huda"}, {ID: "c3", Name: "Mei Ling Chong"}},
		Tasks:  []HistoryTask{{Title: "Send Mei Ling's CV", DueOn: time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)}},
	}
	raw, err := json.Marshal(CatchUpSections(Section{Title: "Job", Text: "Title: Finance Manager"}, h, redact.Identity{}, now, zone))
	require.NoError(t, err)
	sent := string(raw)
	for _, name := range []string{"Farid", "Hassan", "Nurul", "Huda", "Mei Ling"} {
		assert.NotContains(t, sent, name)
	}
	assert.Contains(t, sent, "Candidate 1 was added at Interview")
	assert.Contains(t, sent, "The client prefers Candidate 2 over Candidate 1.")
	assert.Contains(t, sent, "Send Candidate 3")
}

func TestCatchUpIsForACandidateOrAJob(t *testing.T) {
	_, err := CheckQuestion(Question{SubjectType: "application", SubjectID: "appl_1", Kind: KindCatchUp})
	assert.Error(t, err, "not for a candidate's job")
	for _, subject := range []string{"candidate", "job"} {
		_, err := CheckQuestion(Question{SubjectType: subject, SubjectID: "x_1", Kind: KindCatchUp})
		assert.NoError(t, err)
	}
}

func TestCandidatesWhoShareASurnameKeepTheirOwnNumbers(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	h := History{
		Notes:  []HistoryNote{{Kind: "client_meeting", At: now, Body: "Aisyah wants Siti Tan and Wei Tan met this week; Tan family names are common."}},
		People: []Person{{ID: "c1", Name: "Siti Tan"}, {ID: "c2", Name: "Wei Tan"}},
	}
	raw, err := json.Marshal(CatchUpSections(Section{Title: "Job", Text: "Title: Finance Manager"}, h, redact.Identity{}, now, zone))
	require.NoError(t, err)
	sent := string(raw)
	assert.Contains(t, sent, "wants Candidate 1 and Candidate 2 met this week", "each whole name its own number")
	assert.Contains(t, sent, "a candidate family names", "a name two share is no one in particular")
	assert.NotContains(t, sent, "Tan")
}

func TestWhatTheAskerMayNotSeeIsSaidNotReadNotNone(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	h := History{NotRead: Kinds{Notes: true, ClientAnswers: true}}
	got := map[string]string{}
	for _, s := range CatchUpSections(Section{Title: "Job", Text: "Title: Finance Manager"}, h, redact.Identity{}, now, zone) {
		got[s.Title] = s.Text
	}
	assert.Equal(t, catchUpNotRead, got["Notes and calls (newest first; sensitive ones are never included)"])
	assert.Equal(t, catchUpNotRead, got["The client's answers on shortlist links (newest first)"])
	assert.Equal(t, "(none in the last 90 days)", got["Stage moves (newest first)"], "read, and none")
}

// How a call ended (its outcome, 1.195.0) is read with it, and shown as the
// last contact without the AI; never anyone's name.
func TestCatchMeUpSaysHowACallEnded(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	h := History{Notes: []HistoryNote{{Kind: "call", Outcome: "call_back", Body: "Siti is driving, ring after lunch", At: now.Add(-time.Hour)}}}
	sections := CatchUpSections(Section{Title: "Candidate profile", Text: "Accountant"}, h, redact.IdentityOf("Siti Aisyah", "", ""), now, zone)
	raw, err := json.Marshal(sections)
	require.NoError(t, err)
	assert.Contains(t, string(raw), "Call (outcome: asked to be called back):")
	assert.NotContains(t, string(raw), "Siti")
	p := PlainCatchUp(h, now.AddDate(0, 0, -CatchUpDays), now, zone)
	require.NotNil(t, p.LastContact)
	assert.Equal(t, "call_back", p.LastContact.Outcome)
	assert.Empty(t, p.LastContact.Body)
}

func TestTheAIReadsAMoveByTheJobsOwnStages(t *testing.T) {
	now := time.Date(2026, 12, 13, 10, 0, 0, 0, zone)
	screening, phone, shortlisted := "screening", "Phone screen", "Shortlisted"
	h := History{Moves: []HistoryMove{
		{OnJob: OnJob{ApplicationID: "a1", CandidateID: "c1", JobTitle: "Senior Auditor", CompanyName: "Maybank"},
			From: &screening, To: "screening", FromStepName: &phone, ToStepName: &shortlisted, At: now},
		{OnJob: OnJob{ApplicationID: "a2", CandidateID: "c2", JobTitle: "Auditor", CompanyName: "Maybank"}, To: "screening", At: now},
	}}
	raw, err := json.Marshal(CatchUpSections(Section{Title: "Job", Text: "Title: Senior Auditor"}, h, redact.Identity{}, now, zone))
	require.NoError(t, err)
	sent := string(raw)
	assert.Contains(t, sent, "moved from Phone screen to Shortlisted", "a move within one kind, by the job's own stages")
	assert.NotContains(t, sent, "moved from Screening to Screening")
	assert.Contains(t, sent, "was added at Screening", "the kind's word when no stage of the job's was recorded")
}
