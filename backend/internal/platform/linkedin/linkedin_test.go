package linkedin

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNormalize(t *testing.T) {
	for in, want := range map[string]string{
		"linkedin.com/in/siti":                            "https://www.linkedin.com/in/siti",
		"https://my.linkedin.com/in/siti-aisyah-123/?x=1": "https://www.linkedin.com/in/siti-aisyah-123",
		"lnkd.in/abc":                                     "https://lnkd.in/abc",
	} {
		got, ok := Normalize(in)
		assert.True(t, ok, in)
		assert.Equal(t, want, got)
	}
	for _, bad := range []string{"linkedin.com", "example.com/in/siti", "not a url"} {
		_, ok := Normalize(bad)
		assert.False(t, ok, bad)
	}
}

func TestProfile(t *testing.T) {
	for in, want := range map[string]string{
		"linkedin.com/in/siti":                                 "https://www.linkedin.com/in/siti",
		"https://my.linkedin.com/in/Siti-Aisyah-123/?trk=x":    "https://www.linkedin.com/in/Siti-Aisyah-123",
		"http://www.linkedin.com/in/siti-aisyah-123/en":        "https://www.linkedin.com/in/siti-aisyah-123",
		" https://www.linkedin.com/in/siti/details/experience": "https://www.linkedin.com/in/siti",
	} {
		got, key, ok := Profile(in)
		assert.True(t, ok, in)
		assert.Equal(t, want, got, in)
		assert.Equal(t, strings.ToLower(strings.TrimPrefix(want, "https://www.linkedin.com/in/")), key, "one key per profile, whatever the case")
	}
	for _, bad := range []string{"lnkd.in/abc", "linkedin.com/company/maju", "linkedin.com/in/", "example.com/in/siti", ""} {
		_, _, ok := Profile(bad)
		assert.False(t, ok, bad)
	}
}
