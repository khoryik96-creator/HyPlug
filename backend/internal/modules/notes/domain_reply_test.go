package notes

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWhatAReplyMayHold(t *testing.T) {
	words := func(s string) *string { return &s }
	many := make([]string, MaxMentions+1)
	assert.NoError(t, CheckReply(words("Called her, she is keen."), []string{"usr_a"}).Err())
	assert.NoError(t, CheckReply(nil, many[:MaxMentions]).Err(), "words left as they are, and as many tagged as a note takes")
	assert.NoError(t, CheckReply(words(strings.Repeat("林", MaxReply)), nil).Err(), "characters are counted, not bytes")
	for _, empty := range []string{"", " \n\t "} {
		errs := CheckReply(words(empty), nil)
		assert.Len(t, errs, 1)
		assert.Equal(t, "body", errs[0].Field)
		assert.Equal(t, "is required", errs[0].Message)
	}
	long := CheckReply(words(strings.Repeat("x", MaxReply+1)), many)
	assert.Len(t, long, 2, "both are said at once")
	assert.Equal(t, "is too long (at most 10000 characters)", long[0].Message)
	assert.Equal(t, "mentions", long[1].Field)
}

func TestAReplyIsChangedByItsWriterOrWhoMayChangeAnyones(t *testing.T) {
	r := Reply{AuthorID: "usr_ben"}
	assert.True(t, r.MayChange("usr_ben", false))
	assert.False(t, r.MayChange("usr_cara", false))
	assert.True(t, r.MayChange("usr_cara", true))
}
