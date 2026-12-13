package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestKeepPersonsKeepsAPersonsValueAndSaysWhatTheCVSaid(t *testing.T) {
	str := func(s string) *string { return &s }
	before := Profile{FirstName: "Siti", LastName: "Aisyah", CurrentTitle: str("Head of Finance"), CurrentCompany: str("XYZ Berhad"), Phone: nil}
	after := before
	after.FirstName, after.LastName = "SITI", "AISYAH BINTI ALI"
	after.CurrentTitle, after.CurrentCompany, after.Location, after.Phone = str("Finance Manager"), str("XYZ Holdings"), str("Kuala Lumpur"), str("+60123456789")

	said := KeepPersons(&after, before, map[string]bool{"currentTitle": true, "phone": true, "lastName": true})
	assert.Equal(t, map[string]string{"currentTitle": "Finance Manager", "phone": "+60123456789"}, said)
	assert.Equal(t, "Head of Finance", *after.CurrentTitle, "a person's value stays")
	assert.Nil(t, after.Phone, "a phone a person cleared stays cleared")
	assert.Equal(t, "XYZ Holdings", *after.CurrentCompany, "what a CV set follows the CV")
	assert.Equal(t, "Kuala Lumpur", *after.Location, "an empty field is filled")
	assert.Equal(t, "Siti", after.FirstName, "a person's name is kept whole")
	assert.Equal(t, "Aisyah", after.LastName)

	assert.Empty(t, KeepPersons(&after, after, map[string]bool{"currentTitle": true}), "the CV says the same: nothing to suggest")
	assert.Equal(t, []string{"currentTitle", "currentCompany", "firstName"},
		changedFields(before, Profile{FirstName: "Sit", LastName: "Aisyah", CurrentTitle: str("CFO"), CurrentCompany: nil}))
}
