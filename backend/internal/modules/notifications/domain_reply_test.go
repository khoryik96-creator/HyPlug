package notifications

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// One item for each note however many replied to it, by who did last.
func TestRepliesInTheConversationsYouAreIn(t *testing.T) {
	at := time.Date(2026, 12, 30, 9, 0, 0, 0, time.UTC)
	reply := func(id, note, author string, h int, own bool, words string) Reply {
		return Reply{ReplyID: id, NoteID: note, SubjectType: "candidate", SubjectID: "cand_1", SubjectName: "Dana Lim", AuthorID: "usr_" + author, AuthorName: author,
			Excerpt: words, OwnNote: own, At: at.Add(time.Duration(h) * time.Hour)}
	}
	hidden := reply("nrep_s", "note_s", "Farah", -3, false, "Wants 15k.")
	hidden.Sensitive = true
	in := Inputs{Replies: []Reply{ // newest first, as they are read
		reply("nrep_5", "note_a", "Ben", 3, true, "She   is\nkeen. "+strings.Repeat("x", 200)),
		reply("nrep_4", "note_b", "Mei", 2, false, "Agreed."),
		reply("nrep_3", "note_a", "Cara", 1, true, "Called her."),
		reply("nrep_2", "note_a", "Ben", 0, true, "On it."),
		reply("nrep_1", "note_b", "Cara", -1, false, "Let us wait."),
		hidden,
	}}
	seen := at.Add(90 * time.Minute)
	items := Build(in, &seen, WindowAt(at, time.UTC))
	require.Len(t, items, 3)
	assert.Equal(t, "Ben and Cara replied to your note on Dana Lim", items[0].Title, "each once, the latest first")
	assert.True(t, strings.HasPrefix(items[0].Detail, "She is keen. xxx"), items[0].Detail)
	assert.LessOrEqual(t, len([]rune(items[0].Detail)), 140)
	assert.Equal(t, "#/candidates/cand_1?tab=activity&note=note_a&reply=nrep_5", items[0].Href, "opens at the newest")
	assert.Equal(t, "note_reply:note_a", items[0].ID, "the same item when another reply comes")
	assert.Equal(t, KindNoteReply, items[0].Kind)
	assert.True(t, items[0].New)
	assert.Equal(t, "Mei and Cara replied to a note on Dana Lim", items[1].Title, "a note someone else wrote")
	assert.Equal(t, "Agreed.", items[1].Detail)
	assert.Equal(t, "Farah replied to a note on Dana Lim", items[2].Title)
	assert.Equal(t, "A sensitive note: open it to read it", items[2].Detail)
	assert.False(t, items[2].New, "seen")

	in.Replies = append([]Reply{reply("nrep_6", "note_a", "Ravi", 4, true, "Offer her 9k.")}, in.Replies...)
	assert.Equal(t, "Ravi and 2 others replied to your note on Dana Lim", Build(in, nil, WindowAt(at, time.UTC))[0].Title)

	// The morning email: since the last one, and without anyone's words.
	mail := DigestFor(Build(in, nil, WindowAt(at, time.UTC)), at.Add(150*time.Minute))
	require.Len(t, mail, 1)
	subject, body, ok := DigestText(mail, "https://hyplug.example")
	require.True(t, ok)
	assert.Equal(t, "Today: 1 note with replies", subject)
	assert.Contains(t, body, "Replies to your notes, and to notes you replied to or are tagged in\n- Ravi and 2 others replied to your note on Dana Lim (Open it in HyPlug to read it)")
	assert.NotContains(t, body, "9k")
}

// A reply that tags them with @ is said as that, not twice; the others under
// the same note are still said.
func TestAReplyThatTagsYouIsAMention(t *testing.T) {
	at := time.Date(2026, 12, 30, 9, 0, 0, 0, time.UTC)
	on := func(id, author string, h int) Reply {
		return Reply{ReplyID: id, NoteID: "note_a", SubjectType: "job", SubjectID: "jo_1", SubjectName: "Finance Manager", AuthorID: author, AuthorName: author, OwnNote: true,
			Excerpt: "Words.", At: at.Add(time.Duration(h) * time.Hour)}
	}
	in := Inputs{
		Mentions: []Mention{
			{NoteID: "note_a", ReplyID: "nrep_2", SubjectType: "job", SubjectID: "jo_1", SubjectName: "Finance Manager", AuthorName: "Ben", Excerpt: "@You please send two.", At: at.Add(2 * time.Hour)},
			{NoteID: "note_a", ReplyID: "nrep_9", SubjectType: "job", SubjectID: "jo_1", SubjectName: "Finance Manager", AuthorName: "You", Yourself: true, Excerpt: "@You chase it.", At: at.Add(-time.Hour)},
		},
		Replies: []Reply{on("nrep_2", "Ben", 2), on("nrep_1", "Cara", 1)},
	}
	items := Build(in, nil, WindowAt(at, time.UTC))
	require.Len(t, items, 3)
	assert.Equal(t, "Ben mentioned you in a reply on Finance Manager", items[0].Title)
	assert.Equal(t, "@You please send two.", items[0].Detail)
	assert.Equal(t, "#/jobs/jo_1?tab=activity&note=note_a&reply=nrep_2", items[0].Href)
	assert.Equal(t, "mention:nrep_2", items[0].ID, "apart from a tag in the note itself")
	assert.Equal(t, "Cara replied to your note on Finance Manager", items[1].Title)
	assert.Equal(t, "You tagged yourself in a reply on Finance Manager", items[2].Title)

	in.Mentions = nil // mentions switched off: it is a reply like the others
	items = Build(in, nil, WindowAt(at, time.UTC))
	require.Len(t, items, 1)
	assert.Equal(t, "Ben and Cara replied to your note on Finance Manager", items[0].Title)
}
