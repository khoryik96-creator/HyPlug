package boolsearch

import (
	"encoding/json"
	"os"
	"testing"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Bola's search (1.250.0): the AI worker cleans the boolean the AI wrote
// (ai/src/hiringplug_ai/jobs/bola_boolean.py) into one this search reads.
// testdata/bola_cleaned.json holds what it makes of awkward ones; the worker's
// tests check it makes each so, and this that the search reads each.
func TestTheBooleansBolaWritesAreReadBySearch(t *testing.T) {
	raw, err := os.ReadFile("testdata/bola_cleaned.json")
	require.NoError(t, err)
	var cases []struct{ Why, In, Out string }
	require.NoError(t, json.Unmarshal(raw, &cases))
	require.NotEmpty(t, cases)
	for _, c := range cases {
		assert.LessOrEqual(t, utf8.RuneCountInString(c.Out), 1000, c.Why)
		if c.Out == "" {
			continue // nothing left to search by: no boolean is sent
		}
		_, err := Parse(c.Out)
		assert.NoError(t, err, "%s: %q", c.Why, c.Out)
	}
}
