package emails

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAReceivedMessageKeepsItsFormattingButNothingThatRunsOrLoads(t *testing.T) {
	raw := `<html><head><style>
@import url("https://evil.test/x.css");
.MsoNormal { margin: 0; font-family: Calibri; background: url(https://track.test/p.gif) }
</style></head><body>
<p class="MsoNormal" style="color:#1f497d;font-size:11pt" onclick="steal()">Hi <b>Samuel</b></p>
<table width="600" cellpadding="4" bgcolor="#ffffff"><tr><td style="border:1px solid #ccc">Role</td></tr></table>
<script>steal()</script><iframe src="https://evil.test"></iframe><form action="https://evil.test"><input name="p"></form>
<img src="cid:image001.png@01DB3A" alt="Hyppies logo" width="120">
<img src="https://track.test/open.gif" width="1" height="1">
<img src="http://plain.test/logo.png" alt="old">
<a href="https://hyppies.com">Hyppies</a> <a href="javascript:steal()">bad</a>
</body></html>`
	shown, blocked := readableHTML(raw, map[string]string{"image001.png@01db3a": "data:image/png;base64,AAAA"})

	assert.Contains(t, shown, `class="MsoNormal"`)
	assert.Contains(t, shown, `color: #1f497d`, "inline styles stay")
	assert.Contains(t, shown, `<b>Samuel</b>`)
	assert.Contains(t, shown, `cellpadding="4"`)
	assert.Contains(t, shown, `font-family: Calibri`, "the message's own styles stay")
	assert.Contains(t, shown, `src="data:image/png;base64,AAAA"`, "a picture sent with it is shown")
	assert.Contains(t, shown, `data-hp-src="https://track.test/open.gif"`, "a web picture is marked for the web app to load")
	assert.Contains(t, shown, `data-hp-src="https://plain.test/logo.png"`, "an old http address is tried over https")
	assert.Equal(t, 2, blocked)
	assert.Contains(t, shown, `target="_blank"`)
	for _, gone := range []string{"<script", "steal()", "onclick", "<iframe", "<form", "<input", "@import", "url(", "javascript:", "http://plain.test"} {
		assert.NotContains(t, shown, gone)
	}
	assert.NotRegexp(t, `\ssrc="https?:`, shown, "no picture loads from the web by itself")
}

func TestAStyleThatCouldEscapeIsDropped(t *testing.T) {
	shown, _ := readableHTML(`<style>p{color:red}</style ><p>x</p>`, nil)
	assert.Equal(t, 1, strings.Count(shown, "<style>"))
}

func TestAFontTagKeepsItsFontAndNothingElse(t *testing.T) {
	shown, _ := readableHTML(`<font face="Calibri, sans-serif" color="#000000">a</font><font face="Times New Roman">b</font><font color="red" face="x;background:url(https://t.test/a)">c</font>`, nil)
	assert.Equal(t, `<font color="#000000" face="Calibri, sans-serif">a</font><font face="Times New Roman, serif">b</font><font color="red">c</font>`, shown)
}

func TestContentIDsAreMatchedHoweverTheyAreWritten(t *testing.T) {
	ids := contentIDs(`<img src="cid:Logo.PNG@01"><img src='cid:<sig@x>'>`)
	assert.True(t, ids["logo.png@01"])
	assert.True(t, ids["sig@x"])
	shown, _ := readableHTML(`<img src="cid:missing@x" alt="logo">`, nil)
	assert.NotContains(t, shown, "src=", "a picture that could not be had shows its alt text")
}

// Shown as the sender's own app shows it (names and text made up).
func TestAReceivedMessageKeepsItsNumbersItsLayoutAndItsHiddenLines(t *testing.T) {
	for _, c := range []struct{ name, in, want string }{
		{"a list that goes on after a paragraph (Word, Outlook on the web)", `<ol style='margin-top:0cm' start=3 type=1><li>Chairs</li></ol><ol reversed start="5"><li>x</li></ol>`,
			`<ol style="margin-top: 0cm" start="3" type="1"><li>Chairs</li></ol><ol reversed="" start="5"><li>x</li></ol>`},
		{"not a start that is no number", `<ol start="3;x"><li>x</li></ol>`, `<ol><li>x</li></ol>`},
		{"a card laid out from top to bottom", `<style>.card{display:flex;flex-direction:column;gap:8px} .row{display:flex;justify-content:space-between}</style><div class="card">x</div>`,
			"<style>.card { display: flex; flex-direction: column; gap: 8px }\n.row { display: flex; justify-content: space-between }</style>" + `<div class="card">x</div>`},
		{"a preview line for the list of messages stays hidden", `<div style="max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">x</div>`,
			`<div style="max-height: 0; max-width: 0; opacity: 0; overflow: hidden">x</div>`},
		{"an invitation's rule, cut off at the side", `<div style="overflow:hidden; white-space:nowrap"><span style="opacity:.36">____</span></div>`,
			`<div style="overflow: hidden; white-space: nowrap"><span style="opacity: .36">____</span></div>`},
		{"the line under a photo set at the side", `<p>x<br clear=all>y<br clear="x"></p>`, `<p>x<br clear="all"/>y<br/></p>`},
		{"lines pasted from a chat", "<span style=\"white-space-collapse:preserve\">Name: Mei Tan\nNotice: 1 month</span>", "<span style=\"white-space-collapse: preserve\">Name: Mei Tan\nNotice: 1 month</span>"},
	} {
		t.Run(c.name, func(t *testing.T) {
			shown, _ := readableHTML(c.in, nil)
			assert.Equal(t, c.want, shown)
			assertHarmless(t, shown)
		})
	}
}
