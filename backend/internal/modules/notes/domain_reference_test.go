package notes

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"
)

func TestReferenceFileBodySaysWhoTheRefereeIs(t *testing.T) {
	for _, c := range []struct {
		in   ReferenceFromFile
		want string
	}{
		{ReferenceFromFile{}, "Reference check from the file the referee sent."},
		{ReferenceFromFile{RefereeName: "  Tan  Mei Ling "}, "Referee: Tan Mei Ling"},
		{ReferenceFromFile{RefereeRole: "Former manager\nat Acme"}, "Referee: Former manager at Acme"},
		{ReferenceFromFile{RefereeName: "Tan Mei Ling", RefereeRole: "Former manager", Note: " Would hire again. "},
			"Referee: Tan Mei Ling, Former manager\n\nWould hire again."},
		{ReferenceFromFile{Note: "Line one\nLine two"}, "Line one\nLine two"},
	} {
		got, errs := ReferenceFileBody(c.in)
		assert.Empty(t, errs)
		assert.Equal(t, c.want, got)
	}
	_, errs := ReferenceFileBody(ReferenceFromFile{RefereeName: strings.Repeat("a", 201), RefereeRole: strings.Repeat("b", 201), Note: strings.Repeat("c", 10001)})
	assert.Len(t, errs, 3)
}

func TestAReferenceFilesNoteFitsWithItsReferee(t *testing.T) {
	// A long note is refused on the note when the referee's line would make
	// it longer than a reference check note may be (not later, as the body).
	in := ReferenceFromFile{RefereeName: strings.Repeat("a", 200), RefereeRole: strings.Repeat("b", 200), Note: strings.Repeat("c", 9900)}
	_, errs := ReferenceFileBody(in)
	if assert.Len(t, errs, 1) {
		assert.Equal(t, "note", errs[0].Field)
		assert.Contains(t, errs[0].Message, "shorten it by 313")
	}
	in.Note = strings.Repeat("c", 10000-413)
	body, errs := ReferenceFileBody(in)
	assert.Empty(t, errs, "exactly fits")
	assert.Equal(t, MaxBody(KindReference), utf8.RuneCountInString(body))
	_, errs = ReferenceFileBody(ReferenceFromFile{Note: strings.Repeat("c", 10000)})
	assert.Empty(t, errs, "a note alone may be as long as the contract says")
}
