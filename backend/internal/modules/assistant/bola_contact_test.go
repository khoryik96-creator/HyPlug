package assistant

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestContactSectionGivesDatesKindsAndOutcomesOnly(t *testing.T) {
	now := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	h := History{
		Notes: []HistoryNote{
			{Kind: "general", Body: "Dana Lim wants RM 8,500", At: now.AddDate(0, 0, -1)},
			{Kind: "call", Body: "Spoke to Dana Lim about RM 8,500", At: now.AddDate(0, 0, -3), Outcome: "interested"},
			{Kind: "whatsapp", Body: "Dana Lim: ok", At: now.AddDate(0, 0, -5)},
			{Kind: "screening", Body: "Screened", At: now.AddDate(0, 0, -20)},
		},
		Moves: []HistoryMove{
			{OnJob: OnJob{ApplicationID: "app_1", CandidateName: "Dana Lim", JobTitle: "Finance Manager", CompanyName: "Northwind Trading Sdn Bhd"}, To: "interview", At: now.AddDate(0, 0, -2)},
			{OnJob: OnJob{ApplicationID: "app_1", CandidateName: "Dana Lim", JobTitle: "Finance Manager", CompanyName: "Northwind Trading Sdn Bhd"}, To: "submitted", At: now.AddDate(0, 0, -9)},
		},
		Interviews: []HistoryInterview{{OnJob: OnJob{CandidateName: "Dana Lim", JobTitle: "Finance Manager"}, Title: "Dana Lim x Northwind", StartsAt: now.AddDate(0, 0, 4), Status: "scheduled"}},
		Tasks:      []HistoryTask{{Title: "Chase Dana Lim on RM 8,500", DueOn: now}},
	}
	s := ContactSection("Candidate 2", h, now, time.UTC)
	assert.Equal(t, "Contact with Candidate 2 (last 90 days)", s.Title)
	assert.Contains(t, s.Text, "Calls: 2; the last one, call, on Thu 17 Dec 2026: interested.")
	assert.Contains(t, s.Text, "Last WhatsApp messages noted: Tue 15 Dec 2026.")
	assert.Contains(t, s.Text, "Newest note: Note, Sat 19 Dec 2026.")
	assert.Contains(t, s.Text, "Stage: Interview for Finance Manager at Northwind Trading Sdn Bhd, Fri 18 Dec 2026.")
	assert.Contains(t, s.Text, "Next interview: Thu 24 Dec 2026, for Finance Manager.")
	for _, gone := range []string{"Dana", "Lim", "8,500", "RM", "Chase", "Spoke", "Screened"} {
		assert.NotContains(t, s.Text, gone, "never a note's words, a task's title, a name or an amount")
	}

	h.NotRead.Notes = true
	s = ContactSection("Candidate 2", h, now, time.UTC)
	assert.Contains(t, s.Text, "Calls and notes: "+catchUpNotRead)
	assert.NotContains(t, s.Text, "Calls: none")
}

func TestAsksContact(t *testing.T) {
	assert.True(t, AsksContact("when did we last call him?"))
	assert.True(t, AsksContact("have we contacted her?"))
	assert.True(t, AsksContact("when did we last speak to her?"))
	assert.False(t, AsksContact("is she a fit?"))
}
