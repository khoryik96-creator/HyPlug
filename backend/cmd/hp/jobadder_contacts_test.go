package main

import (
	"bytes"
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func TestJobAdderContactsReportPrintsCountsNotPeople(t *testing.T) {
	var out bytes.Buffer
	rules := jobadder.DefaultHealthRules(time.Now())
	printJobAdderHealth(&out, false, rules, jobadder.HealthReport{Scored: 30, Domains: 12,
		Buckets:   map[string]int{"keep": 10, "check": 8, "moved": 7, "dead": 5},
		Reasons:   []jobadder.Counted{{What: "nothing for years", Count: 9}},
		Companies: []jobadder.Counted{{What: "Kebun Hijau Sdn Bhd", Count: 4}}})
	s := out.String()
	assert.Contains(t, s, "30 contacts not live in HyPlug (recent: 3 years; old: 5 years; 12 email domains asked)")
	assert.Contains(t, s, "      10  keep ")
	assert.Contains(t, s, "       5  dead ")
	assert.Contains(t, s, "       9  nothing for years\n")
	assert.Contains(t, s, "       4  Kebun Hijau Sdn Bhd\n")

	out.Reset()
	printJobAdderHealth(&out, true, rules, jobadder.HealthReport{Buckets: map[string]int{}})
	assert.Contains(t, out.String(), "dry run: scored, nothing kept")
	assert.NotContains(t, out.String(), "the reasons most often given")
}

func TestJobAdderContactsFlags(t *testing.T) {
	assert.ErrorContains(t, runJobAdderContacts(context.Background(), nil), "-company is required")
	assert.ErrorContains(t, runJobAdderContacts(context.Background(), []string{"-company", "tnt_x", "-recent", "5", "-dead", "5"}),
		"-dead more than -recent")
}

func TestReleaseBuckets(t *testing.T) {
	got, err := releaseBuckets("keep, check")
	require.NoError(t, err)
	assert.Equal(t, []string{"keep", "check"}, got)
	got, err = releaseBuckets("keep,moved?")
	require.NoError(t, err)
	assert.Equal(t, []string{"keep", "moved"}, got, "moved? as the report prints it")
	got, err = releaseBuckets("all")
	require.NoError(t, err)
	assert.Nil(t, got, "all: every contact")
	_, err = releaseBuckets("keep,good")
	assert.ErrorContains(t, err, `"good" is no bucket`)
	_, err = releaseBuckets(" ")
	assert.ErrorContains(t, err, "name a bucket")
}
