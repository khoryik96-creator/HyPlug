package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func s(v string) *string { return &v }

func TestANewerCVSaysWhereTheyAreNow(t *testing.T) {
	before := Profile{FirstName: "Siti", CurrentTitle: s("Accountant"), CurrentCompany: s("ABC Sdn Bhd"), Industry: s("Manufacturing"),
		Location: s("Ipoh"), Phone: s("+60123456789"), Skills: []string{"Excel"}}
	history := History{Work: []Job{{Title: s("Accountant"), Company: s("ABC Sdn Bhd"), StartDate: s("2020-01"), Current: true}}}
	cv := FromCV{
		Profile: Profile{CurrentTitle: s("Finance Manager"), CurrentCompany: s("XYZ Berhad"), Industry: s("Banking"), Location: s("Kuala Lumpur"),
			Phone: s("+60199999999"), Nationality: s("MY"), Skills: []string{"IFRS"}},
		History: History{Work: []Job{
			{Title: s("Finance Manager"), Company: s("XYZ Berhad"), StartDate: s("2025-03"), Current: true},
			{Title: s("Accountant"), Company: s("ABC Sdn Bhd"), StartDate: s("2020-01"), EndDate: s("2025-02")},
		}},
	}
	after, h := UpdateFrom(before, history, cv)
	assert.Equal(t, "Finance Manager", *after.CurrentTitle)
	assert.Equal(t, "XYZ Berhad", *after.CurrentCompany)
	assert.Equal(t, "Banking", *after.Industry)
	assert.Equal(t, "Kuala Lumpur", *after.Location)
	assert.Equal(t, "+60123456789", *after.Phone, "contact details are only filled in, never replaced")
	assert.Equal(t, "MY", *after.Nationality, "an empty field is filled")
	assert.Equal(t, []string{"Excel", "IFRS"}, after.Skills)
	assert.Len(t, h.Work, 2)

	t.Run("a CV that names no employer leaves the current job", func(t *testing.T) {
		after, h := UpdateFrom(before, history, FromCV{Profile: Profile{Industry: s("  ")}})
		assert.Equal(t, "Accountant", *after.CurrentTitle)
		assert.Equal(t, "Manufacturing", *after.Industry, "a blank value replaces nothing")
		assert.Len(t, h.Work, 1)
	})
	t.Run("a shorter history is not replaced", func(t *testing.T) {
		long := History{Work: append(cv.History.Work, Job{Title: s("Clerk"), StartDate: s("2018")})}
		_, h := UpdateFrom(before, long, FromCV{History: History{Work: cv.History.Work[:1]}})
		assert.Len(t, h.Work, 3)
	})
	t.Run("an old CV found later only fills empty fields", func(t *testing.T) {
		now := History{Work: cv.History.Work}
		old := FromCV{Profile: Profile{CurrentTitle: s("Clerk"), CurrentCompany: s("Old Co"), Nationality: s("MY")},
			History: History{Work: []Job{{Title: s("Clerk"), Company: s("Old Co"), StartDate: s("2018"), Current: true}}}}
		after, h := UpdateFrom(Profile{CurrentTitle: s("Finance Manager")}, now, old)
		assert.Equal(t, "Finance Manager", *after.CurrentTitle)
		assert.Equal(t, "Old Co", *after.CurrentCompany, "empty, so filled")
		assert.Equal(t, now.Work, h.Work)
	})
}

func TestANewerCVKeepsTheDescriptionsWrittenOnTheProfile(t *testing.T) {
	history := History{Work: []Job{{Title: s("Accountant"), Company: s("ABC Sdn Bhd"), StartDate: s("2020-01"), Current: true, Description: s("Ran the month-end close.")}}}
	cv := FromCV{History: History{Work: []Job{
		{Title: s("Finance Manager"), Company: s("XYZ Berhad"), StartDate: s("2025-03"), Current: true},
		{Title: s("Accountant"), Company: s("abc sdn bhd"), StartDate: s("2020-01"), EndDate: s("2025-02")},
	}}}
	_, h := UpdateFrom(Profile{FirstName: "Siti"}, history, cv)
	assert.Nil(t, h.Work[0].Description)
	assert.Equal(t, "Ran the month-end close.", *h.Work[1].Description, "the same job, at the same employer")
}

func TestTheSameHistoryAgainIsNoChange(t *testing.T) {
	stored := History{Work: []Job{{Title: s("Accountant"), StartDate: s("2020-01"), Current: true}}}
	// As a CV may give it: an empty company, an untidy date.
	_, changed := historyChange(History{Work: []Job{{Title: s("Accountant "), Company: s(""), StartDate: s(" 2020-01"), Current: true}}}, stored)
	assert.False(t, changed)
	_, changed = historyChange(History{Work: []Job{{Title: s("Finance Manager"), Current: true}}}, stored)
	assert.True(t, changed)
}

// A CV fills the first email and phone when empty, never the alternates: its
// number written another way, or one that is not a number, is not a second one.
func TestACVNeverFillsTheAlternates(t *testing.T) {
	before := Profile{FirstName: "Siti", Phone: s("+60123456789")}
	for _, phone := range []string{"012-345 6789", "12345", "+60 19 888 7777"} {
		after, _ := UpdateFrom(before, History{}, FromCV{Profile: Profile{Phone: s(phone), Email: s("siti@example.com")}})
		assert.Nil(t, after.AltPhone, phone)
		assert.Equal(t, "+60123456789", *after.Phone, phone)
	}
	after, _ := UpdateFrom(Profile{FirstName: "Siti"}, History{}, FromCV{Profile: Profile{Phone: s("012-345 6789")}})
	assert.Equal(t, "012-345 6789", *after.Phone, "an empty phone is filled")
	assert.Nil(t, after.AltPhone)
}

// Leaving out what the rules refuse always ends, even when putting a field
// back cannot answer the rule.
func TestKeepingWhatTheRulesAllowEnds(t *testing.T) {
	stuck := Profile{FirstName: "Siti", Phone: s("+60123456789"), AltPhone: s("+60123456789")}
	_, err := keepAllowed(stuck, stuck, "MY")
	assert.Error(t, err)
	got, err := keepAllowed(Profile{FirstName: "Siti", Phone: s("012-345 6789"), AltPhone: s("+60123456789")},
		Profile{FirstName: "Siti", AltPhone: s("+60123456789")}, "MY")
	assert.NoError(t, err)
	assert.Nil(t, got.Phone, "their alternate number is not their phone too")
	assert.Equal(t, "+60123456789", *got.AltPhone)
}

// A CV that counted before fills only what is empty: a person's corrections
// since, a skill taken off among them, stay.
func TestACVThatCountedOnlyFillsWhatIsEmpty(t *testing.T) {
	s := func(v string) *string { return &v }
	work := []Job{{Title: s("Finance Lead"), Company: s("XYZ"), StartDate: s("2025"), Current: true}}
	cv := FromCV{FillOnly: true, Profile: Profile{CurrentTitle: s("Finance Manager"), CurrentCompany: s("XYZ"), Skills: []string{"Excel", "SAP"}},
		History: History{Work: []Job{{Title: s("Finance Manager"), Company: s("XYZ"), StartDate: s("2025"), Current: true}}}}
	after, h := UpdateFrom(Profile{CurrentTitle: s("Finance Lead"), Skills: []string{"Excel"}}, History{Work: work}, cv)
	assert.Equal(t, "Finance Lead", *after.CurrentTitle)
	assert.Equal(t, "XYZ", *after.CurrentCompany)
	assert.Equal(t, []string{"Excel"}, after.Skills)
	assert.Equal(t, work, h.Work)

	after, h = UpdateFrom(Profile{}, History{}, cv)
	assert.Equal(t, []string{"Excel", "SAP"}, after.Skills)
	assert.Equal(t, cv.History.Work, h.Work)
}
