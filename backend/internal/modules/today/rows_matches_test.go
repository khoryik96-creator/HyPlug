package today

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAPossibleMatchRowNamesTheFirstFewAndCountsTheRest(t *testing.T) {
	at := time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)
	in := Inputs{
		Jobs: map[string]Job{"job_1": {ID: "job_1", Title: "Talent Acquisition Lead", CompanyID: "co_1", Company: "Bluewater Logistics"}},
		Matches: []JobMatches{
			{JobID: "job_1", At: at, People: []Named{{"c1", "Dana Lim"}, {"c2", "Arif Rahman"}, {"c3", "Mei Tan"}, {"c4", "Farah Aziz"}, {"c5", "Bea Lim"}}},
			{JobID: "job_gone", At: at, People: []Named{{"c9", "Someone"}}}, // a job they can no longer see
		},
	}
	rows := matchRows(in)
	require.Len(t, rows, 1)
	r := rows[0]
	assert.Equal(t, "possible_match:job_1:"+"1797498000", r.Key, "a later find makes the row anew")
	assert.Equal(t, []Text{strong("5 possible candidates"), plain(" for Talent Acquisition Lead · Bluewater Logistics")}, r.Title)
	assert.Equal(t, "Dana Lim, Arif Rahman, Mei Tan and 2 more", r.Why)
	assert.Equal(t, []string{"c1", "c2", "c3"}, r.People, "those named, for Bola to take the names out (not everyone found: each gets a label)")
	assert.Equal(t, Action{Kind: "open", Label: "See them", Href: "#/jobs/job_1"}, r.Action)
	assert.Equal(t, CatCandidates, r.Category)
	assert.Empty(t, r.Refs.CandidateID)

	in.Matches = in.Matches[:1]
	in.Matches[0].People = in.Matches[0].People[:1]
	one := matchRows(in)[0]
	assert.Equal(t, "Dana Lim", one.Why)
	assert.Equal(t, "c1", one.Refs.CandidateID, "one person: the row is about them")
	assert.Equal(t, strong("1 possible candidate"), one.Title[0])
}

func TestACallAgainRowOpensTheJobOnThem(t *testing.T) {
	at := time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)
	in := Inputs{
		Jobs: map[string]Job{"job_1": {ID: "job_1", Title: "Finance Manager", CompanyID: "co_1", Company: "Northwind Trading"}},
		CallAgain: []JobMatches{
			{JobID: "job_1", At: at, People: []Named{{"c1", "Dana Lim"}, {"c2", "Arif Rahman"}, {"c3", "Mei Tan"}, {"c4", "Farah Aziz"}}},
			{JobID: "job_1", At: at}, // nobody left to tell of
		},
	}
	rows := matchRows(in)
	require.Len(t, rows, 1)
	r := rows[0]
	assert.Equal(t, "call_again:job_1:1797498000", r.Key)
	assert.Equal(t, KindCallAgain, r.Kind)
	assert.Equal(t, "Worth a call", r.Label)
	assert.Equal(t, []Text{strong("4 people worth a call again"), plain(" for Finance Manager · Northwind Trading")}, r.Title)
	assert.Equal(t, "Dana Lim, Arif Rahman, Mei Tan and 1 more", r.Why)
	assert.Equal(t, Action{Kind: "open", Label: "See them", Href: "#/jobs/job_1?show=call-again"}, r.Action)
	assert.Equal(t, []string{Done, Later}, r.Choices)

	in.CallAgain[0].People = in.CallAgain[0].People[:1]
	one := matchRows(in)[0]
	assert.Equal(t, strong("1 person worth a call again"), one.Title[0])
	assert.Equal(t, "c1", one.Refs.CandidateID)
}

func TestAPitchRowNamesTheBestCandidateAndTheCompany(t *testing.T) {
	at := time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)
	posted := 2
	in := Inputs{Pitches: []LeadPitch{
		{LeadID: "lead_1", Title: "Senior Accountant", CompanyName: "Northwind Trading Sdn Bhd", CompanyID: "co_1", Of: "northwind trading", Client: true, PostedDays: &posted, ToldAt: at,
			People: []Named{{"c1", "Dana Lim"}, {"c2", "Arif Rahman"}, {"c3", "Mei Tan"}}},
		{LeadID: "lead_2", Title: "Accountant", CompanyName: "Maju Foods Bhd", ToldAt: at, People: []Named{{"c1", "Dana Lim"}}},
		{LeadID: "lead_3", Title: "Accountant", CompanyName: "Contoh Berhad", ToldAt: at}, // nobody left to pitch
	}}
	rows := pitchRows(in)
	require.Len(t, rows, 2)
	r := rows[0]
	assert.Equal(t, "lead_pitch:lead_1", r.Key)
	assert.Equal(t, "Worth a pitch", r.Label)
	assert.Equal(t, CatClients, r.Category)
	assert.Equal(t, []Text{plain("Pitch "), strong("Dana Lim"), plain(" to "), strong("Northwind Trading Sdn Bhd")}, r.Title)
	assert.Equal(t, "For Senior Accountant · your client · posted 2 days ago · 2 more could fit", r.Why)
	assert.Equal(t, Action{Kind: "open", Label: "Write pitch", Href: "#/leads?lead=lead_1&pitch=c1"}, r.Action)
	assert.Equal(t, []string{Done, Later}, r.Choices)
	assert.Equal(t, Refs{LeadID: "lead_1", CandidateID: "c1", CompanyID: "co_1"}, r.Refs)
	assert.Equal(t, []string{"c1"}, r.People, "for Bola to take the name out")
	assert.Equal(t, at, r.Fact)
	assert.Equal(t, "northwind trading", r.Of, "one of its ads at a time")
	assert.Equal(t, "For Accountant", rows[1].Why, "only what is known")
}

func TestWhatWasDoneAboutAPitchIsSaidInTheArchive(t *testing.T) {
	r := Records{People: map[string]Named{"cand_1": {ID: "cand_1", Name: "Dana Lim"}}, Leads: map[string]string{"lead_1": "Senior Accountant · Northwind Trading"}}
	said := func(f Finished) string {
		f.Kind = KindLeadPitch
		e := describe(f, r, kl)
		assert.Equal(t, "#/leads?lead=lead_1", e.Href)
		assert.False(t, e.Gone)
		return text(e.Title)
	}
	assert.Equal(t, "Dana Lim pitched for Senior Accountant · Northwind Trading", said(Finished{Key: "lead_pitch:lead_1:cand_1", How: Sent, CandidateID: "cand_1"}))
	assert.Equal(t, "Dana Lim could fit Senior Accountant · Northwind Trading", said(Finished{Key: "lead_pitch:lead_1", How: Done, CandidateID: "cand_1"}), "taken off the list")
	assert.Equal(t, "A candidate pitched for Senior Accountant · Northwind Trading", said(Finished{Key: "lead_pitch:lead_1:cand_2", How: Sent, CandidateID: "cand_2"}), "deleted since")
}
