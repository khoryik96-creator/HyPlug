package notifications

// Notes that tag the user with @ (1.114.0), and client meetings and internal
// interviews a colleague listed them on as having joined (1.296.0): each
// opens the record's notes at that note. A sensitive note's words are not
// shown, and no note's words go into the morning email (they stay in HyPlug).

import (
	"strings"
	"time"
)

// MentionDays is how far back notes that tag the user show in the bell.
const MentionDays = 7

// Mention is a note that tags the user, with the name of its record; or a
// meeting or interview a colleague listed them on (JoinedKind). AuthorName is
// who tagged or listed them.
type Mention struct {
	NoteID, SubjectType, SubjectID, SubjectName, AuthorName string
	JoinedKind                                              string // the note's kind when listed as having joined it; "": tagged with @
	Excerpt                                                 string // the note's start
	Yourself                                                bool   // the user tagged themselves
	Sensitive                                               bool
	At                                                      time.Time
}

// MentionEmailDetail stands for a note's words in the morning email.
const MentionEmailDetail = "Open it in HyPlug to read it"

// mentionSensitive stands for a sensitive note's words in the bell.
const mentionSensitive = "A sensitive note: open it to read it"

func mentionItems(in Inputs) []Item {
	out := make([]Item, 0, len(in.Mentions))
	for _, m := range in.Mentions {
		id, title := KindMention+":"+m.NoteID, m.AuthorName+" mentioned you in a note on "+m.SubjectName
		switch {
		case m.JoinedKind != "": // beside a tag with @ in the same note, made another time
			id, title = id+":joined", m.AuthorName+" tagged you on "+joinedWhat(m.JoinedKind)+" with "+m.SubjectName
		case m.Yourself:
			title = "You tagged yourself in a note on " + m.SubjectName
		}
		it := Item{ID: id, Kind: KindMention, At: m.At, Title: title,
			Href: RecordHref(m.SubjectType, m.SubjectID) + "?tab=activity&note=" + m.NoteID, Detail: mentionSensitive}
		if !m.Sensitive {
			it.Detail = clip(strings.Join(strings.Fields(m.Excerpt), " "), 140)
		}
		out = append(out, it)
	}
	return out
}

// joinedWhat names what someone was listed on as having joined, by the kind
// of its note.
func joinedWhat(kind string) string {
	if kind == "internal_interview" {
		return "an internal interview"
	}
	return "a client meeting"
}

// RecordHref is where a record opens in the app.
func RecordHref(subjectType, id string) string {
	switch subjectType {
	case "company":
		return "#/companies/" + id
	case "contact":
		return "#/contacts/" + id
	case "job":
		return "#/jobs/" + id
	}
	return "#/candidates/" + id
}
