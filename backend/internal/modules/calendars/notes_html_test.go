package calendars

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFormattedNotesKeepFormattingOnly(t *testing.T) {
	safe, text := cleanNotes(`<p>Hello&nbsp;<b>Nadia</b></p><p><br></p><ol><li>Bring your IC</li></ol><a href="javascript:x()">click</a><iframe src="https://x.test"></iframe>`)
	assert.Equal(t, "<p>Hello\u00a0<b>Nadia</b></p><p><br></p><ol><li>Bring your IC</li></ol>click", safe)
	assert.Equal(t, "Hello Nadia\n\nBring your IC\nclick", text)

	safe, text = cleanNotes(`<p><br></p><div> </div><script>alert(1)</script>`)
	assert.Empty(t, safe, "no text: no formatted notes")
	assert.Empty(t, text)
}

// Line spacing and the space around a paragraph, as the composer's menu writes them (1.262.0).
func TestFormattedNotesKeepTheirLineSpacing(t *testing.T) {
	notes := `<p style="line-height: 1.8; margin-top: 0px; margin-bottom: 12pt">Hello Nadia</p>`
	safe, _ := cleanNotes(notes)
	assert.Equal(t, notes, safe)
	safe, _ = cleanNotes(`<p style="margin-top: -90px">Hello Nadia</p>`)
	assert.Equal(t, "<p>Hello Nadia</p>", safe)
}
