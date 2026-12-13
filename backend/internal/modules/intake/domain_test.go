package intake

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestProfileURLKeepsAPersonsOwnAddress(t *testing.T) {
	url, ok := ProfileURL("my.linkedin.com/in/Siti-Example/en?trk=x")
	assert.True(t, ok)
	assert.Equal(t, "https://www.linkedin.com/in/Siti-Example", url)
	for _, bad := range []string{"linkedin.com/company/maju", "lnkd.in/x", "siti"} {
		_, ok := ProfileURL(bad)
		assert.False(t, ok, bad)
	}
}

func TestSameProfileNamesOnlyWhoTheUserMaySee(t *testing.T) {
	assert.Equal(t, "Already in HyPlug: Siti has this LinkedIn profile. Skipped.", SameProfile("Siti"))
	assert.NotContains(t, SameProfile(""), "Siti")
	assert.Len(t, []rune(clip(strings.Repeat("é", 600))), 500)
}

func TestCleanSenderKeepsWhatCanBeTheirs(t *testing.T) {
	assert.Equal(t, Sender{Name: "Farid Hassan", Phone: "+60 12-345 6789", Email: "farid@example.com"},
		CleanSender("  Farid   Hassan ", " +60 12-345 6789 ", " Farid@Example.COM "))
	assert.Equal(t, Sender{}, CleanSender("", "", "not an address"), "an address without an @ is left out")
	assert.Equal(t, "", CleanSender(strings.Repeat("a", 201), "", "").Name, "longer than a name can be")
	assert.Equal(t, "", CleanSender("", strings.Repeat("1", 41), "").Phone, "longer than a number can be")
}
