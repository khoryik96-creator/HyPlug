package notes

// Call outcomes (1.195.0), as plain rules: how a call ended, in one tap, kept
// on the call's note. Only calls with a candidate or a client's contact take
// one (a screening call, a call, an update call, a business development
// call); a reference check, a client meeting or an internal interview never
// does. The record's Activity holds the outcome only, never the note's words.

import (
	"slices"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Outcomes are how a call can end, in the order they are offered.
var Outcomes = []string{"interested", "not_now", "not_interested", "call_back", "no_answer", "voicemail"}

// OutcomeCallBack is a call the other person asked to have again: its day
// can be set as a reminder right there.
const OutcomeCallBack = "call_back"

// outcomeKinds are the kinds of note that take an outcome.
var outcomeKinds = []string{"screening", KindCall, "update_call", "bd_call"}

// TakesOutcome reports whether a note of this kind is a call that takes an outcome.
func TakesOutcome(kind string) bool { return slices.Contains(outcomeKinds, kind) }

// CheckOutcome says what is wrong with an outcome ("" for none) on a note of
// this kind.
func CheckOutcome(kind, outcome string) apperr.FieldErrors {
	var errs apperr.FieldErrors
	switch {
	case outcome == "":
	case !slices.Contains(Outcomes, outcome):
		errs.Add("outcome", "is not an outcome of a call")
	case !TakesOutcome(kind):
		errs.Add("outcome", "only a screening call, a call, an update call or a business development call has an outcome")
	}
	return errs
}

// WithOutcomeChange adds an edit's change of outcome to what the record's
// Activity says of it (EditChanges): "outcome" among the parts changed, and
// from what to what (nil for none), with whether the note is sensitive
// (OutcomeSeenBy). The outcome only, never the words.
func WithOutcomeChange(changes map[string]any, from, to string, sensitive bool) map[string]any {
	parts, _ := changes["changed"].([]string)
	changes["changed"] = append(parts, "outcome")
	changes["outcome"] = map[string]any{"from": orNil(from), "to": orNil(to)}
	if sensitive {
		changes["sensitive"] = true
	}
	return changes
}

// OutcomeSeenBy is an Activity entry's changes as someone sees them: a
// sensitive note's outcome (how that call ended, as its note says) only for
// those who may read sensitive notes; the others see that it changed.
func OutcomeSeenBy(changes map[string]any, canSensitive bool) map[string]any {
	if _, has := changes["outcome"]; canSensitive || !has || changes["sensitive"] != true {
		return changes
	}
	out := make(map[string]any, len(changes)-1)
	for k, v := range changes {
		if k != "outcome" {
			out[k] = v
		}
	}
	return out
}

func orNil(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// callBackTitle starts a call back's reminder (a reminder of a call whose
// outcome is call back) instead of "Reminder".
const callBackTitle = "Call back"
