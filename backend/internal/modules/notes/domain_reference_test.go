package notes

import (
	"strings"
	"testing"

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
