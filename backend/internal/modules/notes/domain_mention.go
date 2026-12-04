package notes

// Teammates tagged with @ in a note (1.114.0): who may be, as plain rules.

import (
	"slices"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Mention is a teammate tagged in a note.
type Mention struct {
	UserID, Name string
}

// Mentionable is a teammate who may be tagged in a note on a record.
type Mentionable struct {
	ID, Name      string
	SeesSensitive bool // so may be tagged in a sensitive note too
}

// Teammate is an active user of the company.
type Teammate struct {
	ID, Name string
}

// MaxMentions is the most teammates one note may tag.
const MaxMentions = 20

// Tagged is the teammates a note tags, once each in the order given,
// without empty ids. Its author may tag themselves (1.129.0): the note then
// reminds them in their bell.
func Tagged(ids []string) []string {
	out := []string{}
	for _, id := range ids {
		if id != "" && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// CannotRead says why a teammate may not be tagged in a note like d: who is
// them as the app acts for them, and seesRecord whether they see its record
// (a candidate out of their scope, they do not). "" when they may be.
func CannotRead(name string, who authz.Principal, seesRecord bool, d Draft) string {
	switch {
	case !who.Can(api.PermissionNotesRead) || !seesRecord:
		return name + " cannot see this " + d.SubjectType
	case d.Sensitive && !who.Can(api.PermissionNotesSensitiveRead):
		return name + " cannot read sensitive notes"
	case d.Kind == KindTranscript && !who.Can(api.PermissionCandidatesCompensationRead):
		return name + " cannot read a whole call"
	}
	return ""
}
