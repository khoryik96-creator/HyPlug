package notes

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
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
	assert.Error(t, errs.Err(), "other notes stay at 10,000 characters")
	_, errs = Normalize(Draft{Kind: KindTranscript, Body: strings.Repeat("中", 100201)}, true)
	assert.Error(t, errs.Err(), "counted in characters, not bytes")
}
