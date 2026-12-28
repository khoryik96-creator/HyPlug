package calendars

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
)

const testSignature = `<p><br></p><div data-signature="true"><p>Best, <b>Demo</b></p></div>`

// The interview's changed instructions take the old ones' place in the message
// the candidate has, whatever stands around them.
func TestChangedInstructionsTakeTheirOldPlaceInAFormattedMessage(t *testing.T) {
	for name, tc := range map[string]struct{ html, before, after, want string }{
		"above a signature":     {"<p>Bring your IC.</p>" + testSignature, "Bring your IC.", "Come to level 5.", "<p>Come to level 5.</p>" + testSignature},
		"between other words":   {"<p>Hi Dana,</p><p>Bring your IC.</p><p>See you.</p>", "Bring your IC.", "Come to level 5.", "<p>Hi Dana,</p><p>Come to level 5.</p><p>See you.</p>"},
		"made bold in part":     {"<p>Bring <b>your</b> IC.</p><p>See you.</p>", "Bring your IC.", "Come to level 5.", "<p>Come to level 5.</p><p>See you.</p>"},
		"of two paragraphs":     {"<p>Bring your IC.</p><p>Level 5.</p><p>See you.</p>", "Bring your IC.\n\nLevel 5.", "Come at ten.\nLevel 6.\n\nCall first.", "<p>Come at ten.<br>Level 6.</p><p>Call first.</p><p>See you.</p>"},
		"after their beginning": {"<p>Bring</p><p>Bring your IC.</p>", "Bring your IC.", "Come to level 5.", "<p>Bring</p><p>Come to level 5.</p>"},
		"first in a wrapper":    {"<div><p>Bring your IC.</p><p>See you.</p></div>", "Bring your IC.", "Come to level 5.", "<p>Come to level 5.</p><div><p>See you.</p></div>"},
		"last in a wrapper":     {"<div><p>Hi Dana,</p><p>Bring your IC.</p></div><p>See you.</p>", "Bring your IC.", "Come to level 5.", "<div><p>Hi Dana,</p></div><p>Come to level 5.</p><p>See you.</p>"},
		"taken out":             {"<p>Bring your IC.</p><p>See you.</p>", "Bring your IC.", "", "<p>See you.</p>"},
		"written as text":       {"<p>Bring your IC.</p>", "Bring your IC.", "Fees < 5 & <b>IC</b>", "<p>Fees &lt; 5 &amp; &lt;b&gt;IC&lt;/b&gt;</p>"},
		"not in it: above it":   {"<p>We meet on Tuesday.</p>", "Bring your IC.", "Come to level 5.", "<p>Come to level 5.</p><p>We meet on Tuesday.</p>"},
		"the first: above it":   {testSignature, "", "Bring your IC.", "<p>Bring your IC.</p>" + testSignature},
	} {
		t.Run(name, func(t *testing.T) {
			got := reworded(tc.html, tc.before, tc.after)
			assert.Equal(t, tc.want, got)
			assert.True(t, wellFormed(got), got)
		})
	}
}

func TestChangedInstructionsTakeTheirOldPlaceInAPlainMessage(t *testing.T) {
	assert.Equal(t, "Hi Dana,\nCome to level 5.\nSee you.", rewordedText("Hi Dana,\r\nBring your IC.\r\nSee you.", "Bring your IC.", "Come to level 5."))
	assert.Equal(t, "Come to level 5.\n\nRewritten in Outlook.", rewordedText("Rewritten in Outlook.", "Bring your IC.", "Come to level 5."), "not in it any more: above it")
	assert.Equal(t, "Come to level 5.\n\nSee you.", rewordedText("See you.", "", "Come to level 5."))
	assert.Equal(t, "See you.", rewordedText("Bring your IC.\n\nSee you.", "Bring your IC.", ""))
}

func TestAnInvitationsMessageOnceItWasChanged(t *testing.T) {
	plain := store.CalendarEvent{Notes: "Bring your IC."}
	formattedRow := store.CalendarEvent{Notes: "Bring your IC.", NotesHtml: ptr("<p>Bring your IC.</p>" + testSignature)}
	fromOutlook := store.CalendarEvent{Notes: "Bring your IC, please.\r\n\r\nSee you.", OutlookBody: true}
	change := func(row store.CalendarEvent, before, after string, html *string) []any {
		next, rewritten := changedMessage(row, before, after, html)
		return []any{next.notes, text(next.html), rewritten}
	}
	const was, is = "Bring your IC.", "Come to level 5."
	assert.Equal(t, []any{is, "", false}, change(plain, was, is, nil))
	assert.Equal(t, []any{is, "<p>Come to level 5.</p>" + testSignature, false}, change(formattedRow, was, is, nil))
	assert.Equal(t, []any{"Come to level 5.\n\nBring your IC, please.\n\nSee you.", "", true}, change(fromOutlook, was, is, nil), "still the one written in Outlook")
	for name, row := range map[string]store.CalendarEvent{"plain": plain, "formatted": formattedRow, "from Outlook": fromOutlook} {
		assert.Equal(t, []any{row.Notes, text(row.NotesHtml), row.OutlookBody}, change(row, was, was, nil), "%s: nothing changed", name)
		assert.Equal(t, []any{is, "<p>Come to <b>level 5</b>.</p>x", false}, change(row, was, is, ptr(`<p onclick="x()">Come to <b>level 5</b>.</p><script>y()</script>x`)), "%s: the whole of it, made safe", name)
		assert.Equal(t, []any{"", "", false}, change(row, was, "", ptr("<p><br></p>")), "%s: nothing said any more", name)
	}
}

func TestTheFormOpensWithTheMessageTheCandidateHas(t *testing.T) {
	assert.Nil(t, messageHTML(store.CalendarEvent{}))
	assert.Equal(t, "<p>Bring your IC &amp; photo.<br>Level 5.</p><p>See you.</p>", text(messageHTML(store.CalendarEvent{Notes: "Bring your IC & photo.\r\nLevel 5.\r\n \r\n\r\nSee you."})))
	html := "<p>Bring your IC.</p>" + testSignature
	assert.Equal(t, html, text(messageHTML(store.CalendarEvent{Notes: "Bring your IC.", NotesHtml: &html})))
	// Outlook's join details are Outlook's to write: they are not opened, nor sent twice.
	withDetails := "See you.\n\n" + testRule + "\nMicrosoft Teams meeting\nClick here to join the meeting<" + testJoin + ">\n" + testRule
	assert.Equal(t, "<p>See you.</p>", text(messageHTML(store.CalendarEvent{Notes: withDetails, JoinUrl: ptr(testJoin), OutlookBody: true})))
}
