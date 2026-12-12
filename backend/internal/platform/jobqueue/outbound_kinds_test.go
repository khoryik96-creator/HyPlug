package jobqueue

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// Review of 1.179.0 (1.180.1): the morning search is a paid internet
// search, held after a restore as a Job leads search is.
func TestPaidLeadSearchesAreHeldAfterARestore(t *testing.T) {
	t.Parallel()
	for _, kind := range []api.JobKind{api.JobKindLeadSearchRun, api.JobKindLeadMorningSearch} {
		assert.True(t, slices.Contains(Outbound, kind), "%s", kind)
	}
}
