package jobs

import (
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func TestARewriteFitsTheBlindAdsLimits(t *testing.T) {
	long := strings.Repeat("Keep a large sorting hub running smoothly, every shift. ", 35) // ~2000 characters
	items := make([]string, 60)
	for i := range items {
		items[i] = long
	}
	jd := api.BlindJd{JobTitle: strings.Repeat("Hub Manager ", 30), AboutClient: strings.Repeat("A regional group. ", 200),
		Responsibilities: items, Requirements: items, NiceToHave: items, WhyJoin: items}
	title, text := RewriteText(jd, "Hub Manager")
	assert.LessOrEqual(t, utf8.RuneCountInString(title), MaxBlindTitle)
	assert.LessOrEqual(t, utf8.RuneCountInString(text), MaxBlindText, "a person's edit could not be longer either")
	assert.True(t, strings.HasSuffix(text, "every shift."), "cut at a whole line: %q", text[len(text)-40:])

	_, short := RewriteText(api.BlindJd{JobTitle: "Clerk", AboutClient: "A firm."}, "Clerk")
	assert.Equal(t, "About our client\nA firm.", short, "short ones are kept whole")
}

func TestARewriteTheAINeverAnsweredIsShownAsFailed(t *testing.T) {
	now := time.Date(2026, 11, 8, 12, 0, 0, 0, time.UTC)
	runs := expireStale([]BlindRewrite{
		{ID: "fresh", Status: "queued", CreatedAt: now.Add(-5 * time.Minute)},
		{ID: "lost", Status: "queued", CreatedAt: now.Add(-RewriteGivesUpAfter - time.Minute)},
		{ID: "done", Status: "done", CreatedAt: now.Add(-48 * time.Hour)},
	}, now)
	assert.Equal(t, "queued", runs[0].Status, "still being written")
	assert.Equal(t, "failed", runs[1].Status, "so the ad can be rewritten again")
	assert.Contains(t, *runs[1].Error, "took too long")
	assert.Equal(t, "done", runs[2].Status)
	assert.Nil(t, runs[2].Error)
}

func TestWhatKeptAnAdOffIsSaidOnlyWhileItDoes(t *testing.T) {
	written := time.Date(2026, 11, 8, 4, 0, 0, 0, time.UTC)
	today, before := time.Date(2026, 11, 8, 0, 0, 0, 0, time.UTC), written.Add(-24*time.Hour)
	past := "The closing date has passed; change it before publishing."
	draft := AdDetails{Status: "draft", Description: ptr("Run the hub."), PublishBlind: true}
	late := draft
	late.ClosesOn = &before
	live := draft
	live.Status = "published"
	for name, c := range map[string]struct {
		problem *string
		ad      AdDetails
		changed time.Time
		job     string
		want    string
	}{
		"nothing did":                              {ad: draft, changed: written, job: "open"},
		"its closing date has passed":              {problem: &past, ad: late, changed: written, job: "open", want: past},
		"a new closing date":                       {problem: &past, ad: draft, changed: written.Add(time.Minute), job: "open"},
		"the job open again, the ad as it was":     {problem: ptr("Only open jobs can be advertised; this job is on hold."), ad: draft, changed: written, job: "open"},
		"the date changed, the job closed since":   {problem: &past, ad: draft, changed: written.Add(time.Minute), job: "filled", want: "Only open jobs can be advertised; this job is filled."},
		"changed while the AI wrote":               {problem: ptr(changedMeanwhile), ad: draft, changed: written, job: "open", want: changedMeanwhile},
		"changed then, and again after":            {problem: ptr(changedMeanwhile), ad: draft, changed: written.Add(time.Minute), job: "open"},
		"the AI took too long":                     {problem: ptr(tookTooLong), ad: draft, changed: written, job: "open", want: tookTooLong},
		"the AI took too long, but they are at it": {problem: ptr(tookTooLong), ad: draft, changed: written.Add(time.Minute), job: "open"},
		"put up by hand":                           {problem: ptr(changedMeanwhile), ad: live, changed: written, job: "open"},
	} {
		assert.Equal(t, c.want, KeptOff(c.problem, written, c.ad, c.changed, c.job, today), name)
	}
}

func TestTheAIIsToldWhatTheClientGoesBy(t *testing.T) {
	assert.Equal(t, "XLO, https://xlo.example, Mei Tan", RemoveAlso(nil, Client{Name: "XLO Express (M) Sdn Bhd", Website: "https://xlo.example", Contacts: []string{"Mei Tan", "Mei", "Tan"}}))
	assert.Equal(t, "Project Falcon", RemoveAlso(ptr(" Project Falcon "), Client{Name: "Global Contoh Berhad"}), "a common first word is not its name")
}
