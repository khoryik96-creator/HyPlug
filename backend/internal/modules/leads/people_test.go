package leads

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
)

func TestShownPeopleAreThoseTheViewerMaySeeInOrderWithCVTextOnlyForCVReaders(t *testing.T) {
	snip := "[[interviews]] and offers"
	why := []byte(`{"score":0.8,"strength":"strong","words":[],"title":"Recruiter","passage":"hired 40 engineers"}`)
	rows := []store.LeadPeopleRow{
		{LeadID: "a", CandidateID: "c1", Why: why},
		{LeadID: "a", CandidateID: "hidden"},
		{LeadID: "a", CandidateID: "c2", Snippet: &snip},
		{LeadID: "b", CandidateID: "c1", Why: []byte("not json")},
	}
	briefs := map[string]PersonBrief{"c1": {Name: "Aina"}, "c2": {Name: "Fiona"}}

	got := shownPeople(rows, briefs, true)
	assert.Len(t, got["a"], 2, "one they may not see left out")
	assert.Equal(t, "Aina", got["a"][0].Name)
	assert.Equal(t, "hired 40 engineers", *got["a"][0].Why.Passage)
	assert.Equal(t, snip, *got["a"][1].Snippet)
	assert.Nil(t, got["b"][0].Why, "an unreadable reading is left out, not an error")

	got = shownPeople(rows, briefs, false)
	assert.Nil(t, got["a"][0].Why.Passage, "no CV passage without documents:read")
	assert.Equal(t, "Recruiter", *got["a"][0].Why.Title, "the rest of why stays")
	assert.Nil(t, got["a"][1].Snippet)

	var many []store.LeadPeopleRow
	for range 8 {
		many = append(many, store.LeadPeopleRow{LeadID: "a", CandidateID: "c1"})
	}
	assert.Len(t, shownPeople(many, briefs, true)["a"], peopleShown)
}
