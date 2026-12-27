package notes

// A reference check recorded from a file the referee sent (1.158.0): the
// rules, as plain functions on plain values.

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// KindReference is a reference check, typed or recorded from a file.
const KindReference = "reference"

// File is the file a reference check was recorded from: a document on the
// candidate's CV and files, linked by id. Available is false once it was
// deleted or moved to the Bin there (the note shows it as removed).
type File struct {
	DocumentID, FileName string
	Available            bool
}

// ReferenceFromFile is what is said with a reference file: all optional.
type ReferenceFromFile struct {
	RefereeName, RefereeRole, Note string
	SaveKey                        string // names it for every try at saving it (save_once.go)
}

// Longest referee name or role, note, and the note with the referee's line
// over it (shorter than a reference check typed in: MaxBody), in characters.
const (
	maxReferee       = 200
	maxReferenceNote = 10000
	maxReferenceBody = 10000
)

// ReferenceFileBody is a reference check note's words for a file: who the
// referee is and the note, or a line saying it came from a file. The file
// itself shows with the note (its name is not copied into it).
func ReferenceFileBody(in ReferenceFromFile) (string, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	name, role, note := squeeze(in.RefereeName), squeeze(in.RefereeRole), strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(name) > maxReferee {
		errs.Add("refereeName", fmt.Sprintf("is too long (at most %d characters)", maxReferee))
	}
	if utf8.RuneCountInString(role) > maxReferee {
		errs.Add("refereeRole", fmt.Sprintf("is too long (at most %d characters)", maxReferee))
	}
	if utf8.RuneCountInString(note) > maxReferenceNote {
		errs.Add("note", fmt.Sprintf("is too long (at most %d characters)", maxReferenceNote))
	}
	referee := name
	switch {
	case name != "" && role != "":
		referee = name + ", " + role
	case name == "":
		referee = role
	}
	var lines []string
	if referee != "" {
		lines = append(lines, "Referee: "+referee)
	}
	if note != "" {
		lines = append(lines, note)
	}
	if len(lines) == 0 {
		return "Reference check from the file the referee sent.", errs
	}
	body := strings.Join(lines, "\n\n")
	// The note is kept with the referee's line above it: too long together is
	// refused here (on the note, before any file is stored) rather than as the
	// note's body once the file is kept.
	if n := utf8.RuneCountInString(body); n > maxReferenceBody && len(errs) == 0 {
		errs.Add("note", fmt.Sprintf("is too long with the referee's name and role (at most %d characters in all; shorten it by %d)",
			maxReferenceBody, n-maxReferenceBody))
	}
	return body, errs
}

// squeeze trims s and turns each run of spaces and line breaks into one space.
func squeeze(s string) string { return strings.Join(strings.Fields(s), " ") }
