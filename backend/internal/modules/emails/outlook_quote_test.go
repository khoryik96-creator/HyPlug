package emails

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

// What a reply or forward keeps of the message it quotes (names and text made up).
func TestAQuotedMessageKeepsItsTablesListsAndLines(t *testing.T) {
	for _, c := range []struct{ name, in, want string }{
		{"cells from Google Sheets: the widths are on the cols alone",
			`<table style="table-layout:fixed;width:0px"><colgroup><col width="170"><col><col style="width:112.5pt" span="2"></colgroup><tbody><tr><td>Mei Tan</td></tr></tbody></table>`,
			`<table style="table-layout: fixed; width: 0px"><colgroup><col width="170"/><col/><col style="width: 112.5pt" span="2"/></colgroup><tbody><tr><td>Mei Tan</td></tr></tbody></table>`},
		{"a col's width from a style block", `<style>.c{width:90px;position:fixed}</style><table><colgroup><col class="c"></colgroup><tbody><tr><td>x</td></tr></tbody></table>`,
			`<table><colgroup><col style="width: 90px"/></colgroup><tbody><tr><td>x</td></tr></tbody></table>`},
		{"a list by letters, one that goes on at 3, an item's own number", `<ol type="a"><li>Projector</li></ol><ol start=3 type=1><li>Chairs</li><li value="7">Lamp</li></ol><ul type="square"><li>x</li></ul>`,
			`<ol type="a"><li>Projector</li></ol><ol start="3" type="1"><li>Chairs</li><li value="7">Lamp</li></ol><ul type="square"><li>x</li></ul>`},
		{"nothing else in a list's numbers", `<ol start="3;x" type="url(x)"><li value="-">x</li></ol>`, `<ol><li>x</li></ol>`},
		{"lines pasted from a chat", "<span style=\"white-space-collapse:preserve;text-wrap-mode:wrap\">Name: Mei Tan\nNotice: 1 month</span>",
			"<span style=\"white-space-collapse: preserve; text-wrap-mode: wrap\">Name: Mei Tan\nNotice: 1 month</span>"},
		{"which way it reads", `<p dir="rtl">x</p>`, `<p dir="rtl">x</p>`},
		{"not what hides or lays out a page", `<div style="display:flex;flex-direction:column;overflow:hidden;opacity:0;max-height:0;gap:9px;color:red">x</div>`, `<div style="color: red">x</div>`},
	} {
		t.Run(c.name, func(t *testing.T) {
			assert.Equal(t, c.want, sanitizeOutlookHTML(c.in))
			assert.Equal(t, c.want, sanitizeOutlookHTML(c.want), "saved again, a draft stays as it is")
		})
	}
}

// White words on a navy page stay readable in the reply: the page goes with
// them, and what the person writes above them stays on white.
func TestAQuotedMessageBringsThePageItWasWrittenOn(t *testing.T) {
	const (
		dark = `<style>body{background:#0f1420;color:#e8ecf3;font-family:Arial,sans-serif;margin:0;padding:24px} h1{color:#fff} p{color:#dfe5ee}</style>`
		page = `<div style="background: #0f1420; color: #e8ecf3; font-family: Arial, sans-serif; padding: 24px">`
		lead = `<p style="color: #dfe5ee">See you.</p>`
	)
	for _, c := range []struct{ name, in, want string }{
		{"all of it", dark + `<h1>Booked</h1><p>See you.</p>`, page + `<h1 style="color: #fff">Booked</h1>` + lead + `</div>`},
		{"below what Outlook writes above it",
			dark + `<body><p><br></p><hr><div id="divRplyFwdMsg"><p><b>From:</b> Arif Rahman</p></div><hr><p>See you.</p></body>`,
			`<p><br/></p><hr/><div><p><b>From:</b> Arif Rahman</p></div>` + page + `<hr/>` + lead + `</div>`},
		{"what was written above it stays as it was", dark + `<body><div style="color:black">Thanks</div><hr><div id="divRplyFwdMsg">From</div><p>See you.</p></body>`,
			`<div style="color: black">Thanks</div><hr/><div>From</div>` + page + lead + `</div>`},
		{"a quote with none of Outlook's lines", dark + `<body><p><br></p><blockquote style="margin:0 0 0 1em">Hi</blockquote><p>See you.</p></body>`,
			`<p><br/></p><blockquote style="background: #0f1420; color: #e8ecf3; font-family: Arial, sans-serif; padding: 24px; margin: 0 0 0 1em">Hi</blockquote>` + page + lead + `</div>`},
		{"set by the body tag", `<body bgcolor="0F1420" text="#ffffff" link="#9ecbff"><p>Hi <a href="https://t.test">x</a></p></body>`,
			`<div style="background-color: #0F1420; color: #ffffff"><p>Hi <a href="https://t.test" style="color: #9ecbff" target="_blank" rel="noopener">x</a></p></div>`},
		{"set on html", `<style>html{background:#0f1420}</style><body style="color:#fff"><p>Hi</p></body>`, `<div style="background: #0f1420; color: #fff"><p>Hi</p></div>`},
		{"a font alone", `<style>body{font:14px Arial,sans-serif;background:#ffffff;color:#000000;padding:9px}</style><p>Hi</p>`, `<div style="font: 14px Arial, sans-serif"><p>Hi</p></div>`},
		{"from right to left", `<body dir="rtl"><p>Hi</p></body>`, `<div style="direction: rtl"><p>Hi</p></div>`},
		{"black on white needs none", `<body bgcolor="#FFFFFF" text="#000000" dir="ltr" style="word-wrap:break-word"><p>Hi</p></body>`, `<p>Hi</p>`},
		{"nothing that loads or leaves its place", `<body style="background:#0f1420 url(https://t.test/a);color:#fff;position:fixed;margin:-99px;width:9px"><p>Hi</p></body>`,
			`<div style="background: #0f1420; color: #fff"><p>Hi</p></div>`},
	} {
		t.Run(c.name, func(t *testing.T) {
			got := sanitizeOutlookHTML(c.in)
			assert.Equal(t, c.want, got)
			assert.Equal(t, got, sanitizeOutlookHTML(got), "saved again, a draft stays as it is")
		})
	}
	long := sanitizeOutlookHTML(strings.Replace(dark, "p{", "p{letter-spacing:0;text-indent:0;word-spacing:0;line-height:1.5;margin:0 0 0 0;", 1) + strings.Repeat(`<p style="font-weight:bold">x</p>`, maxDraftHTML/60))
	assert.True(t, strings.HasPrefix(long, page+`<p style="font-weight: bold">x</p>`), "one too long for all of its formatting keeps its page still: %.200s", long)
}

// Reading a message, and answering it, take no longer when it is made to:
// the server would stand still for everyone, a mailbox's lock held.
func TestAMessageMadeToKeepTheServerBusyIsDoneAtOnce(t *testing.T) {
	fill := func(start, each, end string) string {
		return start + strings.Repeat(each, (readingHTMLLimit-len(start)-len(end)-1)/len(each)) + end
	}
	half := strings.Repeat("screen,", readingHTMLLimit/2/7)
	classes := strings.Repeat("z ", 200_000)
	for name, raw := range map[string]string{
		"a very long class around the rest":  fill(`<style>`+strings.Repeat(".q .b{color:red}", 300)+`</style><div class="`+classes+`">`, `<p class=b>x</p>`, `</div>`),
		"a very long list of screens":        fill(`<style>@media `+half+`screen{`, `@media all{}`, `}</style><p>x</p>`),
		"the same, on the style's own tag":   fill(`<style media="`+half+`screen">`, `@media all{}`, `</style><p>x</p>`),
		"many blocks for one kind of screen": fill(`<style>@media (max-width:480px){`, `@media (min-width:1px){p{}}`, `}</style><p>x</p>`),
	} {
		t.Run(name, func(t *testing.T) {
			began := time.Now()
			_, _ = readableHTML(raw, nil)
			read := time.Since(began)
			_ = sanitizeOutlookHTML(raw)
			t.Log("read", read, "quoted", time.Since(began)-read)
			assert.Less(t, time.Since(began), 60*time.Second)
		})
	}
}
