package notes

// Editing a saved note in place (1.156.0), as plain rules: what was written,
// who is tagged and who joined can change; its kind, its date, its writer,
// its record and whether it is sensitive stay as logged, so the dashboard's
// and reports' counts (by kind and created_at) never move.

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// KindWhatsApp is WhatsApp messages brought in: kept as they were sent.
const KindWhatsApp = "whatsapp"

// Edit is a change to a saved note. Nil parts are left as they are.
type Edit struct {
	Version   int32       // the note's version as read
	Body      *string     // what it says now
	Mentions  *[]string   // everyone tagged with @ in it now
	Attendees *[]string   // who else joined a client meeting or internal interview now
	Reminders []time.Time // days to be reminded of it (/date): those it does not remind of yet are added (1.184.1)
	Outcome   *string     // how the call ended now ("" takes it off; 1.195.0)
	JobBrief  *bool       // tagged Job brief now (1.308.0)
}

// Editable reports whether a note of this kind can be edited: not a whole
// call as recorded (transcript), nor WhatsApp messages brought in.
func Editable(kind string) bool {
	return kind != KindTranscript && kind != KindWhatsApp
}

// MayEdit reports whether a user who may edit notes (notes:update) may edit
// this one: their own, or any with notes.any:update ("Edit anyone's notes").
// Deleting is its own permission (MayDelete): a role may edit and delete none.
func MayEdit(n Note, userID string, canEditAny bool) bool {
	return canEditAny || n.AuthorID == userID
}

// heldLine is the first line the server writes on a call logged later or
// made by someone else ("Call on 8 Nov 2026 by Hafiz"), and the blank line
// after it.
var heldLine = regexp.MustCompile(`^Call on \d{1,2} [A-Z][a-z]{2} \d{4} by [^\n]+\n\n`)

// EditedBody is a note's body after an edit: trimmed, with the old body's
// "Call on … by …" line kept as it was (the day and caller stay as logged;
// one sent with the edit is put back as it was).
func EditedBody(old, body string) string {
	body = strings.TrimSpace(body)
	held := heldLine.FindString(old)
	if held == "" {
		return body
	}
	if strings.HasPrefix(body+"\n\n", held) {
		body = strings.TrimSpace(strings.TrimPrefix(body+"\n\n", held))
	}
	if body == "" {
		return ""
	}
	return held + body
}

// CheckEdit says what is wrong with an edit of a note of this kind (its
// body already through EditedBody).
func CheckEdit(kind string, body *string, mentions, attendees *[]string) apperr.FieldErrors {
	var errs apperr.FieldErrors
	if body != nil {
		switch n := utf8.RuneCountInString(strings.TrimSpace(heldLine.ReplaceAllString(*body, ""))); {
		case n == 0:
			errs.Add("body", "is required")
		case utf8.RuneCountInString(*body) > MaxBody(kind):
			errs.Add("body", fmt.Sprintf("is too long (at most %d characters)", maxWritten(kind)))
		}
	}
	if mentions != nil && len(*mentions) > MaxMentions {
		errs.Add("mentions", fmt.Sprintf("tags too many teammates (at most %d)", MaxMentions))
	}
	if attendees != nil {
		if len(*attendees) > 0 && !MayHaveAttendees(kind) {
			errs.Add("attendees", "only a client meeting or an internal interview has people who joined it")
		} else {
			errs = append(errs, CheckAttendees(kind, *attendees)...)
		}
	}
	return errs
}

// Diff is who is in after and not before (added), and in before and not
// after (removed), by id.
func Diff(before, after []string) (added, removed []string) {
	for _, id := range after {
		if !slices.Contains(before, id) {
			added = append(added, id)
		}
	}
	for _, id := range before {
		if !slices.Contains(after, id) {
			removed = append(removed, id)
		}
	}
	return added, removed
}

// EditChanges is what the record's Activity says of an edit: the note, its
// kind, which parts changed (by name), who was tagged or untagged and who
// joined or was taken off, by id, and the days it now reminds of too
// (YYYY-MM-DD). Never the note's words.
func EditChanges(noteID, kind string, bodyChanged bool, tagged, untagged []string, attendees map[string]any, reminders []string) map[string]any {
	parts := []string{}
	if bodyChanged {
		parts = append(parts, "body")
	}
	if len(tagged) > 0 || len(untagged) > 0 {
		parts = append(parts, "mentions")
	}
	out := map[string]any{"noteId": noteID, "kind": kind}
	if len(tagged) > 0 {
		out["tagged"] = tagged
	}
	if len(untagged) > 0 {
		out["untagged"] = untagged
	}
	if attendees != nil {
		parts = append(parts, "attendees")
		for k, v := range attendees {
			out[k] = v
		}
	}
	if len(reminders) > 0 {
		parts = append(parts, "reminders")
		out["reminders"] = reminders
	}
	out["changed"] = parts
	return out
}
