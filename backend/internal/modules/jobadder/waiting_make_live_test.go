package jobadder

import (
	"reflect"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// Make live can be asked for a whole archive: what is found is ids only, and
// the records themselves are read makeLiveBatch at a time (put). They came
// with what was found, tens of thousands in memory at once.
func TestWhatMakeLiveFindsIsIdsOnly(t *testing.T) {
	t.Parallel()
	for _, row := range []any{store.JobadderWaitingWithRow{}, store.JobadderWaitingNamedRow{}} {
		_, whole := reflect.TypeOf(row).FieldByName("Record")
		assert.False(t, whole, "%T", row)
	}
}
