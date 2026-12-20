package cvformats

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type outcomeKey struct{}

// A save that ran out of its own time is still recorded (kept, or failed):
// the outcome is written on a context its expired deadline does not reach.
func TestASaveThatRanOutOfTimeIsStillRecorded(t *testing.T) {
	expired, cancel := context.WithDeadline(context.WithValue(context.Background(), outcomeKey{}, "log fields"), time.Now().Add(-time.Second))
	defer cancel()
	require.Error(t, expired.Err(), "the save's own context has run out")

	octx, done := outcomeCtx(expired)
	defer done()
	assert.NoError(t, octx.Err(), "the outcome is not given up with the save")
	deadline, ok := octx.Deadline()
	require.True(t, ok, "recording the outcome has a limit of its own")
	assert.WithinDuration(t, time.Now().Add(officeOutcomeTimeout), deadline, 5*time.Second)
	assert.Equal(t, "log fields", octx.Value(outcomeKey{}), "the log fields are kept")
}
