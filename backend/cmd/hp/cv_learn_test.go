package main

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
)

// hp cv-learn says whether readings use the new scorer, and why not, with
// counts per field: never a value.
func TestCVLearnPrintsWhetherTheScorerIsUsed(t *testing.T) {
	var out strings.Builder
	require.NoError(t, printLearned(&out, "run1", documents.LearningRun{
		Finished: true, Version: 3, Examples: 240, Corrections: 260, MinCorrections: 200, Active: true,
		Fields: []documents.LearnedField{
			{Field: "phone", Examples: 240, HeldOut: 48, LearnedRight: 46, FixedRight: 40, Use: true},
			{Field: "email", Examples: 240, HeldOut: 48, LearnedRight: 47, FixedRight: 48},
		},
	}))
	got := out.String()
	for _, want := range []string{
		"learned@3: in use for CV readings (trained on 260 corrections in 240 CVs)",
		"FIELD  EXAMPLES  HELD OUT  LEARNED RIGHT  FIXED RIGHT  USED",
		"phone  240       48        46             40           yes",
		"email  240       48        47             48           no",
	} {
		assert.Contains(t, got, want)
	}

	out.Reset()
	require.NoError(t, printLearned(&out, "run2", documents.LearningRun{Finished: true, Version: 4, Corrections: 12, MinCorrections: 200}))
	assert.Equal(t, "learned@4: kept, not used: trained on 12 corrections, readings need 200\n", out.String())

	out.Reset()
	require.NoError(t, printLearned(&out, "run3", documents.LearningRun{Finished: true, Version: 5, Corrections: 300, MinCorrections: 200}))
	assert.Contains(t, out.String(), "learned@5: kept, not used: it did not read the held-out CVs better than the fixed rules")

	out.Reset()
	require.NoError(t, printLearned(&out, "run4", documents.LearningRun{Batches: 3, BatchesIn: 1}))
	assert.Contains(t, out.String(), "Not trained yet (1 of 3 batches read): is the AI worker running?")
}

// Waiting stops once the run is finished, or when the wait runs out.
func TestCVLearnWaitsUntilTheRunIsFinished(t *testing.T) {
	ctx := context.Background()
	calls := 0
	s, err := waitForLearning(ctx, func() (documents.LearningRun, error) {
		calls++
		return documents.LearningRun{Finished: true, Version: 2}, nil
	}, time.Minute)
	require.NoError(t, err)
	assert.Equal(t, 1, calls)
	assert.Equal(t, 2, s.Version)
	calls = 0
	_, err = waitForLearning(ctx, func() (documents.LearningRun, error) { calls++; return documents.LearningRun{}, nil }, 0)
	require.NoError(t, err)
	assert.Equal(t, 1, calls, "the wait ran out")
}

// hp cv-accuracy prints counts and percentages per field and per reader.
func TestCVAccuracyPrintsCountsOnly(t *testing.T) {
	var out strings.Builder
	require.NoError(t, printAccuracy(&out, documents.AccuracyReport{
		CVs: 4,
		Fields: []documents.AccuracyField{
			{Field: "email", Checked: 4, Right: 3, TwoWays: 2, OtherChosen: 1},
			{Field: "nationality", Checked: 2, Right: 2},
		},
		Readers: []documents.AccuracyReader{{Reader: "rules@16", Checked: 4, Right: 3}, {Reader: "rules@16+learned@2", Checked: 2, Right: 2}},
	}))
	got := out.String()
	for _, want := range []string{
		"CVs a person reviewed: 4",
		"FIELD        CHECKED  RIGHT  READ TWO WAYS  AI'S KEPT",
		"email        4        75%    2              50%",
		"nationality  2        100%   0              -",
		"READER              CHECKED  RIGHT",
		"rules@16            4        75%",
		"rules@16+learned@2  2        100%",
	} {
		assert.Contains(t, got, want)
	}
	out.Reset()
	require.NoError(t, printAccuracy(&out, documents.AccuracyReport{}))
	assert.Equal(t, "no CV a person reviewed yet: nothing to count\n", out.String())
}
