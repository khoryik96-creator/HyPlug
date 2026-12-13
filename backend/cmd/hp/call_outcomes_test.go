package main

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

// hp call-outcomes prints counts and how well the model did: never a call's words.
func TestCallOutcomesPrintsCountsOnly(t *testing.T) {
	var out strings.Builder
	require.NoError(t, printCallOutcomes(&out, notes.OutcomeStatus{}))
	assert.Contains(t, out.String(), "no calls gathered yet")

	at := time.Date(2026, 12, 13, 2, 0, 0, 0, time.UTC)
	accuracy, baseline := float32(0.71), float32(0.4)
	out.Reset()
	require.NoError(t, printCallOutcomes(&out, notes.OutcomeStatus{Examples: 812, Learned: 812, HeldOut: 163, Accuracy: &accuracy, Baseline: &baseline,
		Labels: []string{"call_back", "interested"}, Active: true, GatheredAt: &at, TrainedAt: &at}))
	got := out.String()
	for _, want := range []string{"Calls saved with an outcome (usable to learn from): 812", "at least 200 are needed",
		"from 812 calls (163 held out to check it): right on 71% of those, against 40%", "call_back, interested",
		"Suggests outcomes when calls are saved: yes"} {
		assert.Contains(t, got, want)
	}

	out.Reset()
	require.NoError(t, printCallOutcomes(&out, notes.OutcomeStatus{Examples: 40, GatheredAt: &at}))
	assert.Contains(t, out.String(), "No model learned yet.")
	assert.Contains(t, out.String(), "Suggests outcomes when calls are saved: no")
}
