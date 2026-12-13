package companion

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTheServersPageLocationsFileIsValid(t *testing.T) {
	f, err := ParsePageLocations(pageLocationsFile)
	require.NoError(t, err)
	assert.GreaterOrEqual(t, f.Version, 1)
	assert.Contains(t, f.Find, "profile.name")
	assert.Contains(t, f.Find, "job.about")
}

func TestPageLocationsAreRefusedWhenTheyBreakARule(t *testing.T) {
	ok := `{"version": 2, "find": {"profile.name": ["h1", "[data-test-profile-name]"], "job.about": ["[componentkey=\"x_{id}\"]"]}}`
	f, err := ParsePageLocations([]byte(ok))
	require.NoError(t, err)
	assert.Equal(t, 2, f.Version)
	assert.Equal(t, []string{"h1", "[data-test-profile-name]"}, f.Find["profile.name"])

	twelve := `["a"` + strings.Repeat(`, "a"`, 12) + `]`
	for name, file := range map[string]string{
		"no version":           `{"find": {"profile.name": ["h1"]}}`,
		"version 0":            `{"version": 0, "find": {"profile.name": ["h1"]}}`,
		"no places":            `{"version": 2, "find": {}}`,
		"a bad place name":     `{"version": 2, "find": {"Profile name": ["h1"]}}`,
		"an empty list":        `{"version": 2, "find": {"profile.name": []}}`,
		"13 selectors":         `{"version": 2, "find": {"profile.name": ` + twelve + `}}`,
		"a long selector":      `{"version": 2, "find": {"profile.name": ["` + strings.Repeat("a", 301) + `"]}}`,
		"a blank selector":     `{"version": 2, "find": {"profile.name": ["  "]}}`,
		"markup":               `{"version": 2, "find": {"profile.name": ["<script>"]}}`,
		"a CSS block":          `{"version": 2, "find": {"profile.name": ["h1 { color: red }"]}}`,
		"an escape":            `{"version": 2, "find": {"profile.name": ["h\\\\31"]}}`,
		"a url":                `{"version": 2, "find": {"profile.name": ["a[style*=URL (x)]"]}}`,
		"javascript":           `{"version": 2, "find": {"profile.name": ["a[href^=\"javascript:\"]"]}}`,
		"a line break":         `{"version": 2, "find": {"profile.name": ["h1\n"]}}`,
		"something not a list": `{"version": 2, "find": {"profile.name": "h1"}}`,
		"an unknown field":     `{"version": 2, "find": {"profile.name": ["h1"]}, "run": "x"}`,
	} {
		_, err := ParsePageLocations([]byte(file))
		assert.Error(t, err, name)
	}
}

func TestMergeReadsAddsUpTheSameReadAndDropsEmptyOnes(t *testing.T) {
	got := MergeReads([]ReadCount{
		{Read: "profile", Worked: 3}, {Read: "job_ad", Failed: 2}, {Read: "profile", Worked: 1, Failed: 1}, {Read: "experience"},
	})
	assert.Equal(t, []ReadCount{{Read: "profile", Worked: 4, Failed: 1}, {Read: "job_ad", Failed: 2}}, got)
}

func TestFailingTextSaysWhatFailedInPlainWords(t *testing.T) {
	text := FailingText(Failing{Read: "job_ad", CompanionVersion: "1.21.0", Worked: 2, Failed: 9, Agencies: 3})
	assert.Contains(t, text, "1.21.0's job ad read failed 9 times in the last day and worked 2 times (3 companies)")
	assert.Contains(t, text, "pagelocations.json")
	assert.Contains(t, FailingText(Failing{Read: "new_read", CompanionVersion: "1.22.0", Failed: 5, Agencies: 1}), "new read read failed 5 times")
}

func TestOnlyKnownActionsCanBeTurnedOff(t *testing.T) {
	assert.True(t, IsAction("connect"))
	assert.True(t, IsAction("save_job_ad"))
	assert.False(t, IsAction("delete_everything"))
}
