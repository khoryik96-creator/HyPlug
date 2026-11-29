package contacts

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Saving the email Apollo found: a contact that has it already, in another
// case (a contact's address is kept lower case, Apollo's may not be), is not
// asked to replace it with itself.
func TestSavingApollosEmailComparesAddressesInAnyCase(t *testing.T) {
	has := func(s string) *string { return &s }
	assert.Equal(t, apolloSave, apolloSaveStepFor(nil, "Farah@Maju.example", ""), "none yet: saved")
	assert.Equal(t, apolloHasIt, apolloSaveStepFor(has("farah@maju.example"), "Farah@Maju.example", ""), "the same address")
	assert.Equal(t, apolloHasIt, apolloSaveStepFor(has("farah@maju.example"), "farah@maju.example", ""))
	assert.Equal(t, apolloAsk, apolloSaveStepFor(has("farah.aziz@gmail.com"), "farah@maju.example", ""), "another: ask first")
	assert.Equal(t, apolloAsk, apolloSaveStepFor(has("farah.aziz@gmail.com"), "farah@maju.example", "someone.else@gmail.com"))
	assert.Equal(t, apolloSave, apolloSaveStepFor(has("farah.aziz@gmail.com"), "farah@maju.example", "Farah.Aziz@gmail.com"), "agreed to replace it")
}
