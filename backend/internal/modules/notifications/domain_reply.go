package notifications

// Colleagues' replies under a note, for everyone in its conversation: who
// wrote the note, is tagged in it or replied to it before (1.305.0). One item
// for each note, however many replied, until the user replies themselves; a
// reply that tags them is said as that (KindMention) instead.

import (
	"slices"
	"strconv"
	"strings"
	"time"
)

// Reply is a colleague's reply the user has not answered, with the name of
// the record its note is on.
type Reply struct {
	ReplyID, NoteID, SubjectType, SubjectID, SubjectName string
	AuthorID, AuthorName                                 string // who replied
	Excerpt                                              string // the reply's start
	OwnNote                                              bool   // under a note the user wrote
	Sensitive                                            bool   // the note is
	At                                                   time.Time
}

// replyItems is one item for each note replied to, from its replies newest
// first: who replied, and the newest one's words.
func replyItems(in Inputs) []Item {
	said := map[string]bool{} // those that tag the user, said as that
	for _, m := range in.Mentions {
		if m.ReplyID != "" {
			said[m.ReplyID] = true
		}
	}
	byNote := map[string][]Reply{}
	var notes []string
	for _, r := range in.Replies {
		if said[r.ReplyID] {
			continue
		}
		if byNote[r.NoteID] == nil {
			notes = append(notes, r.NoteID)
		}
		byNote[r.NoteID] = append(byNote[r.NoteID], r)
	}
	out := make([]Item, 0, len(notes))
	for _, id := range notes {
		list := byNote[id]
		newest := list[0]
		which := "a note"
		if newest.OwnNote {
			which = "your note"
		}
		it := Item{ID: KindNoteReply + ":" + id, Kind: KindNoteReply, At: newest.At,
			Title: whoReplied(list) + " replied to " + which + " on " + newest.SubjectName,
			Href:  noteHref(newest.SubjectType, newest.SubjectID, id, newest.ReplyID), Detail: mentionSensitive}
		if !newest.Sensitive {
			it.Detail = clip(strings.Join(strings.Fields(newest.Excerpt), " "), 140)
		}
		out = append(out, it)
	}
	return out
}

// whoReplied names who replied, the latest first and each once: "Ben Tan",
// "Ben Tan and Cara Tan", "Ben Tan and 2 others".
func whoReplied(list []Reply) string {
	var ids, names []string
	for _, r := range list {
		if !slices.Contains(ids, r.AuthorID) {
			ids, names = append(ids, r.AuthorID), append(names, r.AuthorName)
		}
	}
	switch len(names) {
	case 1:
		return names[0]
	case 2:
		return names[0] + " and " + names[1]
	}
	return names[0] + " and " + strconv.Itoa(len(names)-1) + " others"
}

// noteHref opens a record's notes at one of them, and at a reply under it
// when the item is about that.
func noteHref(subjectType, subjectID, noteID, replyID string) string {
	href := RecordHref(subjectType, subjectID) + "?tab=activity&note=" + noteID
	if replyID != "" {
		href += "&reply=" + replyID
	}
	return href
}
