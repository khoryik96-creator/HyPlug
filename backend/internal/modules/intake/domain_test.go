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
