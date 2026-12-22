package notes

// The notes rules, as plain functions on plain values: no database, no HTTP.

import (
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Note is one note on a record.
type Note struct {
	// File is the file a reference check was recorded from (1.158.0); nil for other notes.
	File        *File
	ID          string
	SubjectType string
	SubjectID   string
	Kind        string
	Body        string
	Sensitive   bool
	AuthorID    string
	AuthorName  string
	CreatedAt   time.Time
	Mentions    []Mention  // the teammates tagged with @ in it
	Attendees   []Mention  // who else joined a client meeting or internal interview
	Version     int32      // goes up with each edit (1.156.0)
	EditedAt    *time.Time // when it was last edited; nil when never
	EditedBy    *Mention   // who last edited it; nil when never
	Outcome     string     // how a call ended (Outcomes); "" when none was chosen
	// ImportedFrom is where a copied note came from ("jobadder"); "" for one written here.
	ImportedFrom string
	// Summary is a full call's summary (1.203.0); nil for other notes.
	Summary *Summary
}

// Draft is a note being written.
type Draft struct {
	SubjectType string
	SubjectID   string
	Kind        string
	Body        string
	Sensitive   bool
	Mentions    []string    // the ids of the teammates tagged with @ in it
	Reminders   []time.Time // days its author is reminded of it (/date: CheckReminders)
	Attendees   []string    // who else joined a client meeting or internal interview (CheckAttendees)
	Outcome     string      // how a call ended (CheckOutcome); "" for none
	// SaveKey names the call for every try at saving it ("" for none), and
	// savePrint says what was sent (save_once.go; 1.253.18).
	SaveKey, savePrint string
	// ImportedFrom marks a note copied from elsewhere ("jobadder"; ImportNote),
	// dated WrittenAt (nil: now); "" for one written here.
	ImportedFrom string
	WrittenAt    *time.Time
}

// KindTranscript is a whole call as recorded (both sides), kept beside the
// call's own note: always sensitive, and only for roles that see salaries
// (the salary talk is in it); and longer.
const KindTranscript = "transcript"

// KindCall is a note about a call; one may hold a call recorded into it.
const KindCall = "call"

// MaxBody is the longest a note of a kind may be, in characters: a kept
// call's 100,000 and room for the line saying who made it and when; a call
// note may hold a call recorded into it (when the AI cannot write it shorter).
func MaxBody(kind string) int {
	switch kind {
	case KindTranscript:
		return 100200
	case KindCall:
		return 100000
	}
	return 10000
}

// Normalize trims the note and fills in the default kind. canSensitive says
// whether the author may read (and so write) sensitive notes.
func Normalize(d Draft, canSensitive bool) (Draft, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	d.Body = strings.TrimSpace(d.Body)
	if d.Kind == "" {
		d.Kind = "general"
	}
	if d.Kind == KindTranscript {
		d.Sensitive = true
	}
	switch n := utf8.RuneCountInString(d.Body); {
	case n == 0:
		errs.Add("body", "is required")
	case n > MaxBody(d.Kind):
		errs.Add("body", fmt.Sprintf("is too long (at most %d characters)", MaxBody(d.Kind)))
	}
	if d.Sensitive && !canSensitive {
		errs.Add("sensitive", "you may not write sensitive notes (they need notes.sensitive:read)")
	}
	if len(d.Mentions) > MaxMentions {
		errs.Add("mentions", fmt.Sprintf("tags too many teammates (at most %d)", MaxMentions))
	}
	errs = append(errs, CheckAttendees(d.Kind, d.Attendees)...)
	errs = append(errs, CheckOutcome(d.Kind, d.Outcome)...)
	return d, errs
}

// MayDelete reports whether a user who may delete notes (notes:delete) may
// delete this one: their own, or any with notes.any:delete ("Delete anyone's
// notes"). Apart from editing: a role may edit notes and delete none.
func MayDelete(n Note, userID string, canDeleteAny bool) bool {
	return canDeleteAny || n.AuthorID == userID
}

// Activity is one entry of a record's history.
type Activity struct {
	ID        string
	Action    string
	ActorName string
	Changes   map[string]any
	At        time.Time
}
