package notifications

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNotesThatMentionYou(t *testing.T) {
	at := time.Date(2026, 12, 3, 9, 0, 0, 0, time.UTC)
	in := Inputs{Mentions: []Mention{
		{NoteID: "note_a", SubjectType: "contact", SubjectID: "con_1", SubjectName: "Wei Ling", AuthorName: "Aida",
			Excerpt: "Please   follow up\non the\tbrief. " + strings.Repeat("x", 200), At: at},
		{NoteID: "note_b", SubjectType: "candidate", SubjectID: "cand_1", SubjectName: "Siti", AuthorName: "Aida", Excerpt: "Wants 15k.", Sensitive: true, At: at.Add(time.Hour)},
	}}
	items := Build(in, &at, WindowAt(at, time.UTC))
	require.Len(t, items, 2)
	assert.Equal(t, "Aida mentioned you in a note on Siti", items[0].Title, "newest first")
	assert.Equal(t, "A sensitive note: open it to read it", items[0].Detail, "a sensitive note's words are not shown")
	assert.Equal(t, "#/candidates/cand_1?tab=activity&note=note_b", items[0].Href)
	assert.True(t, items[0].New)
	assert.Equal(t, "mention:note_a", items[1].ID)
	assert.Equal(t, "#/contacts/con_1?tab=activity&note=note_a", items[1].Href)
	assert.True(t, strings.HasPrefix(items[1].Detail, "Please follow up on the brief. xxx"), items[1].Detail)
	assert.LessOrEqual(t, len([]rune(items[1].Detail)), 140)
	assert.False(t, items[1].New, "seen")

	// The morning email: since the last one, and without the notes' words.
	mail := DigestFor(items, at.Add(30*time.Minute))
	require.Len(t, mail, 1)
	assert.Equal(t, MentionEmailDetail, mail[0].Detail)
	subject, body, ok := DigestText(mail, "https://hyplug.example")
	require.True(t, ok)
	assert.Equal(t, "Today: 1 mention", subject)
	assert.Contains(t, body, "Notes that mention you\n- Aida mentioned you in a note on Siti (Open it in HyPlug to read it)")
	assert.NotContains(t, body, "15k")
}

func TestRecordHref(t *testing.T) {
	assert.Equal(t, "#/companies/co_1", RecordHref("company", "co_1"))
	assert.Equal(t, "#/jobs/jo_1", RecordHref("job", "jo_1"))
	assert.Equal(t, "#/contacts/con_1", RecordHref("contact", "con_1"))
	assert.Equal(t, "#/candidates/cand_1", RecordHref("candidate", "cand_1"))
}
