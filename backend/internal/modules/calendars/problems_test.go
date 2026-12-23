package calendars

import (
	"errors"
	"regexp"
	"testing"

	"github.com/stretchr/testify/assert"
)

// Whatever goes wrong with Outlook, the person reads whole sentences: what it
// means and what happens next, never a message written for a developer.
func TestWhatThePersonReadsWhenOutlookFails(t *testing.T) {
	const next = ", so HyPlug kept the busy times it had. It tries again by itself every few minutes."
	internal := errors.New(`pq: relation "calendar_event" is locked`)
	assert.Equal(t, "Outlook did not give your whole calendar"+next, refreshWords(brokenPaging("a check", "https://graph.microsoft.com/v1.0/me/calendarView")))
	assert.Equal(t, "Outlook could not be reached"+next, refreshWords(&providerError{}))
	assert.Equal(t, "Outlook is busy and asked HyPlug to wait"+next, refreshWords(&providerError{Status: 429}))
	assert.Equal(t, "Outlook answered with an error (500)"+next, refreshWords(&providerError{Status: 500}))
	assert.Equal(t, accessWords, refreshWords(&providerError{Status: 403}))
	assert.Equal(t, "Your Outlook calendar has more than 10,000 appointments from last month to three months ahead, more than HyPlug can read, so HyPlug kept the busy times it had. It syncs again once there are fewer.",
		refreshWords(errTooManyEvents), "trying again does not help by itself")
	assert.Equal(t, "HyPlug could not refresh your Outlook calendar, so it kept the busy times it had. It tries again by itself every few minutes.", refreshWords(internal))
	assert.Equal(t, "This Microsoft account has no Outlook mailbox. Connect again.", signInWords(&outlookProblem{what: "This Microsoft account has no Outlook mailbox"}))
	assert.Equal(t, "The candidate has no email address.", pushWords(&stoppedPush{"The candidate has no email address."}))

	sentences := regexp.MustCompile(`^[A-Z][^.]*(\. [A-Z][^.]*)*\.$`)
	for _, cause := range []error{
		internal, &providerError{}, &providerError{Status: 400}, &providerError{Status: 401}, &providerError{Status: 412}, &providerError{Status: 429}, &providerError{Status: 503},
		errTooManyEvents, errAnswerTooBig, errOutOfTime, brokenPaging("a check", ""),
		&reconnectError{"Your Outlook sign-in has ended. Press Reconnect on the Calendar page."},
	} {
		for _, words := range []string{refreshWords(cause), pushWords(cause), signInWords(cause)} {
			assert.Regexp(t, sentences, words)
			assert.NotContains(t, words, "pq:")
			assert.NotContains(t, words, "HTTP")
			assert.NotContains(t, words, "outlook calendar:")
		}
	}
}
