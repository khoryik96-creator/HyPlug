package settings

import (
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// From the review of 1.62.0: Settings › System asks every 10 seconds, and
// each time the server checks read the whole job table (job_health and the
// alert queries) and wrote a file. They are kept for checksFor; a failed
// check is not kept.
func TestTheSlowServerChecksAreKeptAWhile(t *testing.T) {
	clock := time.Date(2026, 11, 29, 9, 0, 0, 0, time.UTC)
	c := checksCache{now: func() time.Time { return clock }}
	loads := 0
	load := func() (*slowChecks, error) {
		loads++
		return &slowChecks{free: uint64(loads)}, nil
	}
	got, err := c.get(load)
	require.NoError(t, err)
	assert.Equal(t, uint64(1), got.free)

	clock = clock.Add(checksFor - time.Second)
	got, err = c.get(load)
	require.NoError(t, err)
	assert.Equal(t, 1, loads, "kept")
	assert.Equal(t, uint64(1), got.free)

	clock = clock.Add(2 * time.Second)
	got, err = c.get(load)
	require.NoError(t, err)
	assert.Equal(t, 2, loads, "checked again once older than checksFor")
	assert.Equal(t, uint64(2), got.free)

	clock = clock.Add(checksFor)
	_, err = c.get(func() (*slowChecks, error) { return nil, errors.New("database down") })
	require.Error(t, err)
	got, err = c.get(load)
	require.NoError(t, err)
	assert.Equal(t, uint64(3), got.free, "a failure is not kept")
	assert.GreaterOrEqual(t, checksFor, 30*time.Second)
	assert.LessOrEqual(t, checksFor, 60*time.Second)
}
