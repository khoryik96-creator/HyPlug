package graphlink

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

const root = "https://graph.microsoft.com/v1.0"

// However Graph writes the path of its link, HyPlug follows it: only where
// the token would go is looked at.
func TestTheTokenGoesOnlyToGraphHoweverItsLinkIsWritten(t *testing.T) {
	for _, link := range []string{
		root + "/me/calendars/AAMk/calendarView?$skip=250",
		root + "/me/calendars('AAMk')/calendarView?$skiptoken=1",
		root + "/users/0f1e-aaaa/calendars/AAMk/calendarview?$skip=250",
		root + "/users('0f1e-aaaa')/calendars('AAMk%3D')/calendarView?$skip=250",
		root + "/Me/MailFolders('AAMk')/messages/microsoft.graph.delta()?$skiptoken=1",
		"https://GRAPH.microsoft.com:443/v1.0/me/calendarView?$skip=250",
	} {
		assert.True(t, Safe(root, link), link)
	}
	for _, link := range []string{
		"",
		"/v1.0/me/calendarView?$skip=250",
		"//graph.microsoft.com/v1.0/me/calendarView",
		"http://graph.microsoft.com/v1.0/me/calendarView",
		"https://graph.microsoft.com:8443/v1.0/me/calendarView",
		"https://graph.microsoft.com.evil.test/v1.0/me/calendarView",
		"https://evil.test/graph.microsoft.com/v1.0/me/calendarView",
		"https://someone@graph.microsoft.com/v1.0/me/calendarView",
		"https://graph.microsoft.com@evil.test/v1.0/me/calendarView",
		"https://graph.microſoft.com/v1.0/me/calendarView",
		"https://graph.microsoft.com/%zz",
	} {
		assert.False(t, Safe(root, link), link)
	}
	assert.False(t, Safe("", ""), "no address is no place to send it")
}

func TestALinkInTheLogNamesNobody(t *testing.T) {
	assert.Equal(t, "https://graph.microsoft.com/v1.0/users({id})/calendars({id})/calendarView",
		Shape("https://graph.microsoft.com/v1.0/users('dana.lim@example.test')/calendars('AAMk%2F1')/calendarView?$skiptoken=secret"))
	assert.Equal(t, "https://graph.microsoft.com/v1.0/users/{id}/Calendars/{id}/calendarview",
		Shape("https://graph.microsoft.com/v1.0/users/dana.lim@example.test/Calendars/AAMk%2F1/calendarview"))
	assert.Equal(t, "https://evil.test/{id}", Shape("https://dana:secret@evil.test/steal?token=1#part"))
	assert.Equal(t, "a link that cannot be read", Shape("https://graph.microsoft.com/%zz"))
}
