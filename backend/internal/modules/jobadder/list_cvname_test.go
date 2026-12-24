package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Someone their résumé renamed is listed by the CV's name, JobAdder's beside
// it, and checked against HyPlug by the name they will be brought in by.
func TestAnArchivePersonTheirCVRenamedIsListedAndMatchedByTheCVsName(t *testing.T) {
	cv, phone := "Nurul Huda binti Azman", "+60 12-555 0131"
	k := keyed{id: "jap_1", jobadderID: "31", first: "Resume", mobile: &phone, cvName: &cv}
	f := k.found()
	assert.Equal(t, cv, f.FullName)
	assert.Equal(t, "Resume", *f.JobAdderName)
	assert.Equal(t, cv, k.looking().Name)

	k.cvName = nil
	assert.Equal(t, "Resume", k.found().FullName)
	assert.Nil(t, k.found().JobAdderName)
	assert.Empty(t, k.looking().Name, "a file's name is nobody's: it neither agrees with another nor differs")
	k.first, k.last = "Nurul Huda", "Azman"
	assert.Equal(t, "Nurul Huda Azman", k.looking().Name)
}
