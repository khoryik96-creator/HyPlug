package notes

// Replies under a note (1.305.0), as plain rules: what one may hold and who
// may change it. A reply is what colleagues say to each other about a note:
// kept apart from the notes themselves (note_reply), it is never counted as a
// call, a meeting or being in touch.

import (
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Reply is what a colleague answered under a note.
type Reply struct {
	ID, NoteID, Body     string
	AuthorID, AuthorName string
	CreatedAt            time.Time
	Mentions             []Mention  // the teammates tagged with @ in it
	Version              int32      // goes up with each edit
	EditedAt             *time.Time // when it was last edited; nil when never
	EditedBy             *Mention   // who last edited it; nil when never
}

// ReplyEdit is a change to a reply. Nil parts are left as they are.
type ReplyEdit struct {
	Version  int32     // the reply's version as read
	Body     *string   // what it says now
	Mentions *[]string // everyone tagged with @ in it now
}

const (
	// MaxReply is the longest a reply may be, in characters (note_reply_body_check).
	MaxReply = 10_000
	// MaxReplies is the most replies one note takes: they are all read with it.
	MaxReplies = 200
)

// CheckReply says what is wrong with a reply's words (nil: not changed) and
// how many it tags. The words are trimmed already.
func CheckReply(body *string, mentions []string) apperr.FieldErrors {
	var errs apperr.FieldErrors
	if body != nil {
		switch n := utf8.RuneCountInString(*body); {
		case strings.TrimSpace(*body) == "":
			errs.Add("body", "is required")
		case n > MaxReply:
			errs.Add("body", fmt.Sprintf("is too long (at most %d characters)", MaxReply))
		}
	}
	if len(mentions) > MaxMentions {
		errs.Add("mentions", fmt.Sprintf("tags too many teammates (at most %d)", MaxMentions))
	}
	return errs
}

// MayChange reports whether a user who may edit (or delete) notes may edit
// (or delete) this reply: their own, or any when they may change anyone's.
func (r Reply) MayChange(userID string, anyones bool) bool {
	return anyones || r.AuthorID == userID
}
