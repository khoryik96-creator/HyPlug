package notifications

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestANotesReminderLinksToItsRecordAndKeepsItsWordsOutOfTheEmail(t *testing.T) {
	now := time.Date(2026, 12, 4, 9, 0, 0, 0, time.UTC)
	w := WindowAt(now, time.UTC)
	tasks := []Task{
		{ID: "tsk_1", Title: "Reminder: offer RM 9,000", DueOn: w.Today, CreatedAt: now.Add(-time.Hour),
			Reminder: &NoteReminder{NoteID: "note_1", SubjectType: "contact", SubjectID: "ct_1", SubjectName: "Aisha Rahman"}},
		{ID: "tsk_2", Title: "Reminder: gone", DueOn: w.Today, CreatedAt: now.Add(-time.Hour),
			Reminder: &NoteReminder{NoteID: "note_2", SubjectType: "candidate", SubjectID: "cand_2"}},
	}
	items := Build(Inputs{Tasks: tasks}, nil, w)
	require.Len(t, items, 2)
	byID := map[string]Item{}
	for _, it := range items {
		byID[it.ID] = it
	}
	seen := byID["task:tsk_1"]
	assert.Equal(t, "Reminder: offer RM 9,000", seen.Title, "in the bell, the note's words")
	assert.Equal(t, "Due today · Aisha Rahman", seen.Detail)
	assert.Equal(t, "#/contacts/ct_1?tab=activity&note=note_1", seen.Href, "the note, as a mention opens it")
	assert.Equal(t, "#/", byID["task:tsk_2"].Href, "a record no longer seen: no name, no link")

	mail := DigestFor(items, now.Add(-24*time.Hour))
	titles := []string{}
	for _, it := range mail {
		titles = append(titles, it.Title)
	}
	assert.ElementsMatch(t, []string{"Reminder of your note on Aisha Rahman", "Reminder of your note"}, titles, "the email names the record, never the note's words")
}
