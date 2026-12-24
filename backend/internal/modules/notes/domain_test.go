package notes

import (
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

func TestNormalize(t *testing.T) {
	d, errs := Normalize(Draft{SubjectType: "candidate", SubjectID: "cand_x", Body: "  Good communicator.\n "}, false)
	require.NoError(t, errs.Err())
	assert.Equal(t, "Good communicator.", d.Body)
	assert.Equal(t, "general", d.Kind)

	_, errs = Normalize(Draft{Body: "  "}, true)
	require.Len(t, errs, 1)
	assert.Equal(t, "body", errs[0].Field)

	_, errs = Normalize(Draft{Body: "Wants 15k", Sensitive: true}, false)
	require.Len(t, errs, 1)
	assert.Equal(t, "sensitive", errs[0].Field, "only those who may read sensitive notes may write them")
}

func TestMayDelete(t *testing.T) {
	n := Note{AuthorID: "usr_a"}
	assert.True(t, MayDelete(n, "usr_a", false), "your own")
	assert.False(t, MayDelete(n, "usr_b", false), "someone else's")
	assert.True(t, MayDelete(n, "usr_b", true), "with notes.any:delete")
}

func TestAWholeCallIsAlwaysSensitiveAndMayBeLonger(t *testing.T) {
	long := strings.Repeat("a", 60000)
	d, errs := Normalize(Draft{Kind: KindTranscript, Body: long}, true)
	assert.NoError(t, errs.Err())
	assert.True(t, d.Sensitive, "salary talk is in a call: it is sensitive whatever was asked")
	_, errs = Normalize(Draft{Kind: KindTranscript, Body: long}, false)
	assert.Error(t, errs.Err(), "only roles that see sensitive notes may keep one")
	_, errs = Normalize(Draft{Kind: "screening", Body: long}, true)
	assert.Error(t, errs.Err(), "other notes hold less")
}

// A note holds what may be written and, over it, the line saying who made
// the call; the answer to a longer one says what may be written.
func TestHowLongANoteMayBe(t *testing.T) {
	for kind, long := range map[string]struct{ kept, written int }{
		"general": {30200, 30000}, "screening": {30200, 30000}, KindReference: {30200, 30000}, // a long call's notes fit
		KindCall: {100000, 100000}, KindTranscript: {100200, 100000},
	} {
		body := strings.Repeat("中", long.kept) // counted in characters, not bytes
		_, errs := Normalize(Draft{Kind: kind, Body: body}, true)
		assert.NoError(t, errs.Err(), kind)
		assert.NoError(t, CheckEdit(kind, &body, nil, nil).Err(), kind)
		body += "中"
		_, errs = Normalize(Draft{Kind: kind, Body: body}, true)
		want := apperr.FieldErrors{{Field: "body", Message: fmt.Sprintf("is too long (at most %d characters)", long.written)}}
		assert.Equal(t, want, errs, kind)
		assert.Equal(t, want, CheckEdit(kind, &body, nil, nil), kind)
	}
}
