package main

import (
	"bytes"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

func TestReadingTheArchivesCVsPrintsCountsAndGroups(t *testing.T) {
	var out bytes.Buffer
	printReadCVs(&out, false, jobadder.ReadCounts{Queued: 200, AlreadyRead: 3, NoResume: 40, TooLarge: 1},
		jobadder.CheckSummary{People: 900, WithResume: 700, Read: 150, Reading: 50, Failed: 2, Groups: []jobadder.CheckGroup{
			{Field: "name", Kind: jobadder.KindConflict, State: jobadder.StatePending, Count: 12},
			{Field: "name", Kind: jobadder.KindFix, State: jobadder.StateAccepted, Count: 38},
			{Field: "title", Kind: jobadder.KindFix, State: jobadder.StateSkipped, Count: 2},
		}})
	s := out.String()
	assert.Contains(t, s, "queued to be read  200\n")
	assert.Contains(t, s, "3 read before (left; -again reads them again), 40 with no résumé, 1 too large to read")
	assert.Contains(t, s, "paid AI            not used: the free rules read them (-ai N has it read N of them too)\n")
	assert.Contains(t, s, "900 people, 700 with files of their own; résumés 150 read, 50 being read, 2 could not be read")
	assert.Contains(t, s, "still being read")
	assert.Contains(t, s, " 12 names that don't match their CV\n")
	assert.Contains(t, s, " 38 names fixed from the CV\n")
	assert.Contains(t, s, " 2 job titles fixes undone: JobAdder's kept\n")

	out.Reset()
	printReadCVs(&out, true, jobadder.ReadCounts{Queued: 5}, jobadder.CheckSummary{Groups: []jobadder.CheckGroup{}})
	assert.Contains(t, out.String(), "dry run: would be read (nothing was queued) 5")
	assert.NotContains(t, out.String(), "still being read")

	out.Reset()
	printReadCVs(&out, false, jobadder.ReadCounts{Queued: 500, WithAI: 100, AITokens: 330_000, AIMost: 360_000, AILeft: 1_900_000},
		jobadder.CheckSummary{})
	assert.Contains(t, out.String(), "100 of them, about 330000 tokens (it stops at 360000), of 1900000 left this month; the rest by the free rules")
}
