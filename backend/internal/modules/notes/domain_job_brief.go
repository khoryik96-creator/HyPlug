package notes

// Job brief (1.308.0), as plain rules: a business development call, an
// update call or a client meeting with a contact in which the client said
// what a job asks for is tagged so, by whoever writes it up or, later,
// whoever may edit it. A job of that client can then use it (jobs module).
// The record's Activity says that a call was tagged, never its words.

import (
	"slices"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// briefKinds are the calls with a client's contact that take the tag.
var briefKinds = []string{"bd_call", "update_call", KindClientMeeting}

// MayBeJobBrief reports whether a note of this kind on this type of record
// can be tagged Job brief (an update call with a candidate cannot).
func MayBeJobBrief(subjectType, kind string) bool {
	return subjectType == "contact" && slices.Contains(briefKinds, kind)
}

// CheckJobBrief says what is wrong with tagging a note (brief) Job brief.
func CheckJobBrief(subjectType, kind string, brief bool) apperr.FieldErrors {
	var errs apperr.FieldErrors
	if brief && !MayBeJobBrief(subjectType, kind) {
		errs.Add("jobBrief", "only a business development call, an update call or a client meeting with a contact can be a job brief")
	}
	return errs
}

// WithJobBriefChange adds the tag put on or taken off by an edit to what the
// record's Activity says of it (EditChanges).
func WithJobBriefChange(changes map[string]any, to bool) map[string]any {
	parts, _ := changes["changed"].([]string)
	changes["changed"] = append(parts, "jobBrief")
	changes["jobBrief"] = map[string]any{"from": !to, "to": to}
	return changes
}
