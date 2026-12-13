package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Undoing a merge (1.192.0): the fields the merge filled go back to what the
// candidate kept had, unless one was changed since.
func TestUnfillFromPutsBackWhatTheMergeFilled(t *testing.T) {
	s := func(v string) *string { return &v }
	keep := Profile{FirstName: "Farid", LastName: "Hassan", CurrentTitle: s("Accountant"), Tags: []string{"finance"}}
	dup := Profile{FirstName: "Farid", LastName: "Hasan", Phone: s("+60123456789"), Location: s("Shah Alam"), CurrentTitle: s("Clerk"), Tags: []string{"audit"}}
	after, filled := FillFrom(keep, dup)
	assert.ElementsMatch(t, []string{"phone", "location", "tags"}, filled)

	restored, changed := UnfillFrom(after, keep, after, filled)
	assert.Empty(t, changed)
	assert.Nil(t, restored.Phone)
	assert.Nil(t, restored.Location)
	assert.Equal(t, []string{"finance"}, restored.Tags)
	assert.Equal(t, "Accountant", *restored.CurrentTitle, "their own values stay")

	edited := after
	edited.Tags = []string{"finance", "audit", "payroll"}
	_, changed = UnfillFrom(edited, keep, after, filled)
	assert.Equal(t, "tags", changed, "a field changed since refuses the undo")

	edited = after
	edited.Location = s("Klang")
	got, changed := UnfillFrom(edited, keep, after, filled)
	assert.Equal(t, "location", changed)
	assert.Equal(t, "Klang", *got.Location, "nothing is put back")
}

func TestFieldChangedReadsAsASentence(t *testing.T) {
	assert.Equal(t, "Farid Hassan's phone was changed", FieldChanged("Farid Hassan", "phone"))
	assert.Equal(t, "Farid Hassan's alternate email was changed", FieldChanged("Farid Hassan", "altEmail"))
	assert.Equal(t, "Farid Hassan's tags were changed", FieldChanged("Farid Hassan", "tags"))
	assert.Equal(t, "Farid Hassan's skills were changed", FieldChanged("Farid Hassan", "skills"))
}
