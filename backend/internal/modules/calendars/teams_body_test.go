package calendars

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"golang.org/x/net/html"
)

const (
	testJoin = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_made-up/0?context=%7b%22Tid%22%3a%22x%22%7d"
	testRule = "________________________________________________________________________________"
	// As Outlook writes them: the line before and after, or both inside.
	olderDetails = `<div style="width:100%; height:20px"><span style="white-space:nowrap; opacity:.36">` + testRule + `</span> </div>
<div class="me-email-text" lang="en-US" style="font-family:'Segoe UI',sans-serif">
<div style="margin-top:24px"><span style="font-size:24px">Microsoft Teams meeting</span> </div>
<div><div style="font-weight:bold"><span>Join on your computer, mobile app or room device</span> </div>
<a class="me-email-headline" href="` + testJoin + `" target="_blank" rel="noreferrer noopener">Click here to join the meeting</a> </div>
<div style="margin-top:20px"><a class="me-email-link" href="https://www.microsoft.com/microsoft-teams/join-a-meeting">Learn more</a> | <a class="me-email-link" href="https://teams.microsoft.com/meetingOptions/?x=1&amp;y=2">Meeting options</a> </div>
</div>
<div style="font-size:14px; margin-bottom:4px"></div>
<div style="width:100%; height:20px"><span style="white-space:nowrap; opacity:.36">` + testRule + `</span> </div>`
	newerDetails = `<div class="me-email-text" lang="en-US" style="max-width:1024px; color:#242424">
<div aria-hidden="true" style="margin-bottom:24px; overflow:hidden; white-space:nowrap">` + testRule + `</div>
<div style="margin-bottom:12px"><span class="me-email-text" style="font-size:24px">Microsoft Teams</span> <a id="meet_invite_block.action.help" class="me-email-link" href="https://aka.ms/JoinTeamsMeeting?omkt=en-US">Need help?</a> </div>
<div style="margin-bottom:6px"><a id="meet_invite_block.action.join_link" class="me-email-headline" href="` + testJoin + `">Join the meeting now</a> </div>
<div><span class="me-email-text-secondary">Meeting ID: </span><span>000 111 222 33</span> </div>
<div><hr><span>For organizers: </span><a id="meet_invite_block.action.organizer_meet_options" href="https://teams.microsoft.com/meetingOptions/?x=1">Meeting options</a> </div>
<div style="margin-bottom:24px; overflow:hidden; white-space:nowrap">` + testRule + `</div>
</div>`
)

func outlookMessage(inside string) string {
	return "<html><head>\r\n<meta http-equiv=\"Content-Type\" content=\"text/html; charset=utf-8\"><style type=\"text/css\">p {margin:0}</style></head><body dir=\"ltr\">" + inside + "\r\n</body></html>"
}

// wellFormed is whether every element opened in a message is closed in it, in turn.
func wellFormed(message string) bool {
	var open []string
	z := html.NewTokenizer(strings.NewReader(message))
	for {
		switch z.Next() {
		case html.ErrorToken:
			return len(open) == 0
		case html.StartTagToken:
			name, _ := z.TagName()
			if !voidElements[string(name)] {
				open = append(open, string(name))
			}
		case html.EndTagToken:
			name, _ := z.TagName()
			if len(open) == 0 || open[len(open)-1] != string(name) {
				return false
			}
			open = open[:len(open)-1]
		case html.TextToken, html.SelfClosingTagToken, html.CommentToken, html.DoctypeToken:
		}
	}
}

func TestATextTakesThePlaceOfAMessagesOwnAboveItsJoinDetails(t *testing.T) {
	const text = "<p>Agenda: <b>fees</b></p>"
	// Outlook's marks are gone once the message was written again on a computer.
	plainer := strings.NewReplacer(` class="me-email-text"`, "", ` class="me-email-headline"`, "", ` class="me-email-link"`, "", ` class="me-email-text-secondary"`, "",
		` id="meet_invite_block.action.help"`, "", ` id="meet_invite_block.action.join_link"`, "", ` id="meet_invite_block.action.organizer_meet_options"`, "")
	for name, details := range map[string]string{"older": olderDetails, "newer": newerDetails, "older, unmarked": plainer.Replace(olderDetails), "newer, unmarked": plainer.Replace(newerDetails)} {
		t.Run(name, func(t *testing.T) {
			for where, inside := range map[string]string{
				"no text yet":            "<div><br></div>\r\n<br>\r\n" + details,
				"a text above":           "Old words &amp; more<br>\r\n" + details,
				"text above in elements": "<p>Old <b>words</b></p><ul><li>One</li></ul>" + details,
				"text below too":         "<p>Old words</p>" + details + "<p>Old words below</p>",
				"a link typed in it":     `<p>Old words, or the spare room <a href="https://teams.microsoft.com/l/meetup-join/another">here</a></p>` + details,
				"its own link typed":     `<p>Old words: <a href="` + testJoin + `">join</a></p>` + details,
				"a line of its own":      "<p>Old words</p><p>" + testRule + "</p><p>Old signature</p>" + details,
			} {
				got := aboveJoinDetails(outlookMessage(inside), testJoin, text)
				assert.Contains(t, got, text+"<br>", where)
				assert.Contains(t, got, details, "%s: the join details stay byte for byte", where)
				assert.NotContains(t, got, "Old", where)
				assert.NotContains(t, got, "another", where)
				assert.Equal(t, 1, strings.Count(got, testJoin), where)
				assert.True(t, strings.HasPrefix(got, "<html><head>") && strings.HasSuffix(got, "</body></html>") && strings.Contains(got, `<body dir="ltr">`+text), "%s: in the message's own body", where)
				assert.True(t, wellFormed(got), "%s: %s", where, got)
				// And again: one text at a time, the join details as they were.
				again := aboveJoinDetails(got, testJoin, "New words")
				assert.Contains(t, again, details, where)
				assert.NotContains(t, again, "Agenda", where)
				none := aboveJoinDetails(got, testJoin, "")
				assert.Contains(t, none, `<body dir="ltr">`+details, "%s: no text, the join details alone", where)
			}
		})
	}
}

// Elements around both the text and the join details stay around the latter.
func TestAWrapperAroundTheTextAndTheJoinDetailsIsKept(t *testing.T) {
	for _, details := range []string{olderDetails, newerDetails} {
		got := aboveJoinDetails(outlookMessage(`<div class="elementToProof" style="color:red">Old words<br>`+details+`</div>`), testJoin, "New words")
		assert.Contains(t, got, `New words<br><div class="elementToProof" style="color:red">`+details)
		assert.NotContains(t, got, "Old")
		assert.True(t, wellFormed(got), got)
	}
	// The line before them in the text's own element, the rest outside it.
	inside := `<div>Old words<br><span>` + testRule + `</span></div><p>Microsoft Teams meeting</p><p><a href="` + testJoin + `">Join</a></p><p>` + testRule + `</p>`
	got := aboveJoinDetails(outlookMessage(inside), testJoin, "New words")
	assert.Contains(t, got, `New words<br><div><span>`+testRule+`</span></div><p>Microsoft Teams meeting</p>`)
	assert.NotContains(t, got, "Old")
	assert.True(t, wellFormed(got), got)
}

func TestAMessageWithoutJoinDetailsGetsTheLink(t *testing.T) {
	got := aboveJoinDetails(outlookMessage("Old words"), "https://teams.microsoft.com/l/meetup-join/a?b=1&c=2", "New words")
	assert.Contains(t, got, "New words")
	assert.Contains(t, got, `href="https://teams.microsoft.com/l/meetup-join/a?b=1&amp;c=2"`)
	assert.NotContains(t, got, "Old")
	assert.Equal(t, "New words<br>", aboveJoinDetails(outlookMessage("Old words"), "", "New words"), "no link to give")
}

func TestATextIsReadWithoutTheJoinDetails(t *testing.T) {
	older := testRule + " \r\nMicrosoft Teams meeting \r\nJoin on your computer, mobile app or room device\r\nClick here to join the meeting<" + testJoin + ">\r\n" +
		"Learn more<https://www.microsoft.com/microsoft-teams/join-a-meeting> | Meeting options<https://teams.microsoft.com/meetingOptions/?x=1>\r\n" + testRule
	newer := testRule + "\r\nMicrosoft Teams Need help?<https://aka.ms/JoinTeamsMeeting>\r\nJoin the meeting now<" + testJoin + ">\r\nMeeting ID: 000 111 222 33\r\n" + testRule
	bare := "Microsoft Teams meeting\nJoin on your computer or mobile app\n" + testJoin
	for name, details := range map[string]string{"older": older, "newer": newer, "without lines": bare} {
		assert.Equal(t, "", withoutJoinDetails(details, testJoin), name)
		assert.Equal(t, "Agenda\r\nFees", withoutJoinDetails("Agenda\r\nFees", testJoin), name)
		assert.Equal(t, "Agenda\nFees", withoutJoinDetails("\r\nAgenda\r\nFees\r\n\r\n"+details+"\r\n", testJoin), name)
		assert.Equal(t, "Agenda\n"+testRule+"\nDana Lim", withoutJoinDetails("Agenda\n"+testRule+"\nDana Lim\n\n"+details, testJoin), "%s: a line of its own stays", name)
	}
	assert.Equal(t, "Agenda\n\nTyped below", withoutJoinDetails("Agenda\n"+older+"\nTyped below", testJoin))
	for _, own := range []string{"We use Microsoft Teams for this", "Join us here: " + testJoin + "\nBring the fee table",
		"Spare room: https://teams.microsoft.com/l/meetup-join/another\nBring the fee table"} {
		assert.Equal(t, own, withoutJoinDetails(own, testJoin), "a person's own words, and links, stay")
		assert.Equal(t, own, withoutJoinDetails(own, ""))
	}
}

// A text taken over from Outlook with its join details in it (HyPlug did so
// before) is sent without them: Outlook writes its own.
func TestAFormattedTextLosesACopyOfTheJoinDetails(t *testing.T) {
	copied := "<p>" + testRule + "</p><p>Microsoft Teams meeting</p><p>Join on your computer</p><p>Click here to join the meeting&lt;" + testJoin + "&gt;</p><p>" + testRule + "</p>"
	for given, want := range map[string]string{
		"<p>Agenda</p>" + copied:                        "<p>Agenda</p>",
		"<p>Agenda</p>" + copied + "<p>Typed below</p>": "<p>Agenda</p><p>Typed below</p>",
		"<p>Agenda<br>" + strings.NewReplacer("<p>", "", "</p>", "<br>").Replace(copied) + "Below</p>": "<p>Agenda<br></p><p><br>Below</p>",
		`<p>Join: <a href="` + testJoin + `">here</a></p><p>Fees</p>`:                                  `<p>Join: <a href="` + testJoin + `">here</a></p><p>Fees</p>`,
		"<p>Agenda</p>": "<p>Agenda</p>",
	} {
		assert.Equal(t, want, withoutJoinBlock(given, ""), given)
		assert.True(t, wellFormed(withoutJoinBlock(given, "")), given)
	}
}
