package notes

// Who else joined a client meeting or an internal interview (1.155.0), as
// plain rules: each is credited with it on their dashboard and in reports,
// as its writer is.

import (
	"fmt"
	"slices"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// The kinds of note that people can join: an internal interview of a
// candidate, and a meeting with a client's contact.
const (
	KindInternalInterview = "internal_interview"
	KindClientMeeting     = "client_meeting"
)

// MaxAttendees is the most people listed as having joined one note (the
// writer aside): usually one to five.
const MaxAttendees = 10

// MayHaveAttendees reports whether people can be listed as having joined a
// note of this kind.
func MayHaveAttendees(kind string) bool {
	return kind == KindInternalInterview || kind == KindClientMeeting
}

// Attendees is who joined, once each in the order given, without empty ids
// and without the writer (authorID): they are credited already.
func Attendees(ids []string, authorID string) []string {
	out := []string{}
	for _, id := range ids {
		if id != "" && id != authorID && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// CheckAttendees says what is wrong with listing these people as having
// joined a note of this kind: only a client meeting or an internal interview
// has them, at most MaxAttendees.
func CheckAttendees(kind string, ids []string) apperr.FieldErrors {
	var errs apperr.FieldErrors
	switch {
	case len(ids) > 0 && !MayHaveAttendees(kind):
		errs.Add("attendees", "only a client meeting or an internal interview has people who joined it")
	case len(ids) > MaxAttendees:
		errs.Add("attendees", fmt.Sprintf("lists too many people (at most %d)", MaxAttendees))
	}
	return errs
}

// AttendeesChange is what the record's Activity says of a change to who
// joined: who was added and who taken off, by id (never the note's words).
// Nil when nothing changed.
func AttendeesChange(before, after []string) map[string]any {
	var added, removed []string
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
	if len(added) == 0 && len(removed) == 0 {
		return nil
	}
	out := map[string]any{"attendees": map[string]any{"from": nonNil(before), "to": nonNil(after)}}
	if len(added) > 0 {
		out["added"] = added
	}
	if len(removed) > 0 {
		out["removed"] = removed
	}
	return out
}

func nonNil(ids []string) []string {
	if ids == nil {
		return []string{}
	}
	return ids
}
