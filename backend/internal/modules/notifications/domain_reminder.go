package notifications

// A note's reminder (/date in it, 1.131.0) is a task: in the bell on its day,
// with the record it is on and a link to the note; the morning email names the
// record, never the note's words.

// NoteReminder is what a task that reminds of a note is about: the record
// the note is on (SubjectName empty when the user may no longer see it).
type NoteReminder struct {
	NoteID, SubjectType, SubjectID, SubjectName string
}

func remindOf(it *Item, r *NoteReminder) {
	if r == nil {
		return
	}
	it.EmailTitle = "Reminder of your note"
	if r.SubjectName == "" {
		return
	}
	it.Detail += " · " + r.SubjectName
	it.EmailTitle += " on " + r.SubjectName
	it.Href = RecordHref(r.SubjectType, r.SubjectID) + "?tab=activity&note=" + r.NoteID // the note, unfolded, as a mention opens it
}
