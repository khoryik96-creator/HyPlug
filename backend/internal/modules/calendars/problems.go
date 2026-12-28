package calendars

import (
	"errors"
	"net/http"
	"strconv"
)

// outlookProblem is an answer of Outlook's HyPlug cannot use: what says so to
// the person, the rest is for the log.
type outlookProblem struct {
	what    string // the start of a sentence, finished by where it is shown (refreshWords, pushWords, signInWords)
	check   string // which check failed
	link    string // the shape of the link it failed on (graphlink.Shape), if any
	shorter bool   // a shorter period may still be read in full
	next    string // what comes next, where trying again does not help by itself (triesAgain when empty)
}

func (e *outlookProblem) Error() string { return "outlook calendar: " + e.check }

const (
	incompleteCalendar = "Outlook did not give your whole calendar"
	unreadableAnswer   = "Outlook gave an answer HyPlug could not read"
)

var (
	errTooManyEvents = &outlookProblem{what: "Your Outlook calendar has more than 10,000 appointments from last month to three months ahead, more than HyPlug can read", check: "more than 10,000 events", next: "It syncs again once there are fewer."}
	errAnswerTooBig  = &outlookProblem{what: "Outlook gave more at once than HyPlug can read", check: "an answer is over 5 MB", shorter: true}
	errOutOfTime     = &outlookProblem{what: "Outlook took too long to give your calendar", check: "the refresh ran out of time"}
)

// whatWentWrong is the start of a sentence saying why Outlook's answer could
// not be used, in the person's words; empty when it is nothing of Outlook's.
func whatWentWrong(cause error) string {
	var problem *outlookProblem
	var provider *providerError
	switch {
	case errors.As(cause, &problem):
		return problem.what
	case !errors.As(cause, &provider):
		return ""
	case provider.Status == 0:
		return "Outlook could not be reached"
	case provider.Status == http.StatusTooManyRequests:
		return "Outlook is busy and asked HyPlug to wait"
	default:
		return "Outlook answered with an error (" + strconv.Itoa(provider.Status) + ")"
	}
}

func accessRefused(cause error) bool {
	var provider *providerError
	return errors.As(cause, &provider) && (provider.Status == http.StatusUnauthorized || provider.Status == http.StatusForbidden)
}

// Why HyPlug may not use a person's Outlook calendar, in their words.
const (
	accessWords       = "Outlook did not let HyPlug use your calendar. Press Reconnect on the Calendar page and approve the calendar permissions."
	connectionChanged = "Your Outlook connection was changed meanwhile. Check it on the Calendar page."
	accountMayNot     = "Your HyPlug account may no longer use the calendar. Ask your HyPlug admin."
	companyChanged    = "Your company's Microsoft connection was changed. Press Reconnect on the Calendar page."
	signInUnreadable  = "HyPlug can no longer open your saved Outlook sign-in. Press Reconnect on the Calendar page."
	signInEnded       = "Your Outlook sign-in has ended. Press Reconnect on the Calendar page."
	originalCalendar  = "Reconnect the original Outlook calendar to manage this invitation."
	anotherAccount    = "You connected another Outlook account since. Send it again to invite its people from the new one."
)

// forAccess is why something was not sent that the person's next sign-in puts
// right: it goes then, without being asked for again.
var forAccess = []string{accessWords, connectionChanged, accountMayNot, companyChanged, signInUnreadable, signInEnded, originalCalendar,
	"Reconnect the original Outlook calendar to manage this interview invitation."} // as it was said until 1.292.1

const triesAgain = "It tries again by itself every few minutes."

// refreshWords tell the person why their calendar was not refreshed, and what
// happens next. Anything not said in words of its own is in the log only.
func refreshWords(cause error) string {
	var reconnect *reconnectError
	var problem *outlookProblem
	next := triesAgain
	if errors.As(cause, &problem) && problem.next != "" {
		next = problem.next
	}
	switch what := whatWentWrong(cause); {
	case errors.As(cause, &reconnect):
		return reconnect.message
	case accessRefused(cause):
		return accessWords
	case what == "":
		return "HyPlug could not refresh your Outlook calendar, so it kept the busy times it had. " + next
	default:
		return what + ", so HyPlug kept the busy times it had. " + next
	}
}

// pushWords tell the person why an appointment was not sent to Outlook.
func pushWords(cause error) string {
	var reconnect *reconnectError
	var stopped *stoppedPush
	var provider *providerError
	switch what := whatWentWrong(cause); {
	case errors.As(cause, &reconnect):
		return reconnect.message
	case errors.As(cause, &stopped):
		return stopped.message
	case accessRefused(cause):
		return accessWords
	case errors.As(cause, &provider) && provider.Status == http.StatusPreconditionFailed:
		return changedInOutlook
	case what == "":
		return "HyPlug could not send this appointment to Outlook. Check it, then send it again."
	default:
		return what + ", so this appointment may not be up to date there. Check it, then send it again."
	}
}

// signInWords tell the person why connecting Outlook did not work.
func signInWords(cause error) string {
	var reconnect *reconnectError
	switch what := whatWentWrong(cause); {
	case errors.As(cause, &reconnect):
		return reconnect.message
	case accessRefused(cause):
		return "Outlook did not let HyPlug use your calendar. Connect again and approve the calendar permissions."
	case what == "":
		return "Outlook could not be connected. Connect again."
	default:
		return what + ". Connect again."
	}
}

// stoppedPush is why HyPlug itself did not send an appointment to Outlook, in
// the person's words.
type stoppedPush struct{ message string }

func (e *stoppedPush) Error() string { return e.message }
