package main

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
)

// hp cv-recheck prints counts per field and document ids: never a value.
func TestCVRecheckPrintsCountsAndDocumentIDsOnly(t *testing.T) {
	var out strings.Builder
	require.NoError(t, printRecheck(&out, "Batch0001", 3, app.CVRecheckReport{
		CVs: 2, Read: 1, Readers: []string{"rules@17"},
		Fields: []documents.RecheckField{
			{Field: "phone", Corrected: 1, NowMatch: 1, Changed: 1},
			{Field: "currentTitle", Corrected: 1, NowMatch: 0, Changed: 0},
		},
		ReadWrong: 1, WrongNowNew: 1,
		StillOff:  map[string][]string{"currentTitle": {"doc_a"}},
	}))
	got := out.String()
	for _, want := range []string{
		"Read again: 1 of 3 CVs, by rules@17 (batch Batch0001)",
		"2 not read yet: is the AI worker running? Count them later with hp cv-recheck -batch Batch0001",
		"1 the rules could not read",
		"FIELD         CORRECTED  NOW MATCH  CHANGED",
		"phone         1          1          1",
		"currentTitle  1          0          0",
		`Flagged "This was read wrong": 1 CVs, 1 read differently now`,
		"Still not what the recruiter set, currentTitle: doc_a",
	} {
		assert.Contains(t, got, want)
	}
	assert.NotContains(t, got, "Still not what the recruiter set, phone", "every phone read now matches")

	out.Reset()
	require.NoError(t, printRecheck(&out, "Batch0002", -1, app.CVRecheckReport{}))
	assert.Equal(t, "Read again: 0 CVs, by none yet (batch Batch0002)\n", out.String(), "an earlier run's batch: how many it queued is not known")
}

// Waiting stops once every CV queued is read, or when the wait runs out.
func TestCVRecheckWaitsUntilAllAreRead(t *testing.T) {
	ctx := context.Background()
	calls := 0
	require.NoError(t, waitForRecheck(ctx, func() (int, error) { calls++; return 2, nil }, 2, time.Minute))
	assert.Equal(t, 1, calls, "all read: no waiting")
	calls = 0
	require.NoError(t, waitForRecheck(ctx, func() (int, error) { calls++; return 0, nil }, 2, 0))
	assert.Equal(t, 1, calls, "the wait ran out: counted as read so far")
}
