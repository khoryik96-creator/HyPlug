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
