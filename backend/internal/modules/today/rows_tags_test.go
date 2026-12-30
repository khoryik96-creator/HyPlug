package today

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func said(parts []Text) string {
	var b strings.Builder
	for _, p := range parts {
		b.WriteString(p.Text)
	}
	return b.String()
}

// A note tags someone once on their list, however many tags it and the
// replies under it hold: by the last, until they reply themselves.
func TestANoteThatTagsYouIsOneRowUntilYouReply(t *testing.T) {
	tag := func(note, reply, by string, h int) Mention {
		return Mention{NoteID: note, ReplyID: reply, SubjectType: "candidate", SubjectID: "cand_1", SubjectName: "Dana Lim", AuthorName: by, At: now.Add(-time.Duration(h) * time.Hour)}
	}
	answered, own := tag("note_c", "", "Mei Tan", 6), tag("note_d", "nrep_3", "Dana Aziz", 7)
	answered.Answered, own.Yourself = true, true
	rows := noteRows(Inputs{Mentions: []Mention{
		tag("note_a", "", "Mei Tan", 5), tag("note_a", "nrep_2", "Arif Rahman", 1), tag("note_a", "nrep_1", "Mei Tan", 3), tag("note_b", "", "Cara Tan", 2), answered, own,
	}}, now, kl)
	require.Len(t, rows, 3, "the note already replied to is off the list")
	assert.Equal(t, "Arif Rahman tagged you in a reply on Dana Lim", said(rows[0].Title))
	assert.Equal(t, "mention:note_a", rows[0].Key, "one row a note: Done takes it off, whichever tagged them")
	assert.Equal(t, "#/candidates/cand_1?tab=activity&note=note_a&reply=nrep_2", rows[0].Action.Href)
	assert.Equal(t, now.Add(-time.Hour), rows[0].Fact, "tagged again, it comes back")
	assert.Equal(t, "Cara Tan tagged you in a note on Dana Lim", said(rows[1].Title))
	assert.Equal(t, "#/candidates/cand_1?tab=activity&note=note_b", rows[1].Action.Href)
	assert.Equal(t, "You tagged yourself in a reply on Dana Lim", said(rows[2].Title))
}
