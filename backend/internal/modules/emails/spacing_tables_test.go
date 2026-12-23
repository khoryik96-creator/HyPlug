package emails

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// spacedTable is a message as the editor writes it with line spacing, space
// after a paragraph and a table put in by hand (web: lineSpacing.ts, tableNew.ts).
const spacedTable = `<p style="line-height: 1.8; margin-top: 0px; margin-bottom: 12pt">Hi Mei,</p><ul style="line-height: normal; margin-top: 0px"><li style="line-height: 1.38; margin-bottom: 12pt">Dana Lim</li></ul>` +
	`<table width="100%" style="width: 100%; border-collapse: collapse"><thead><tr><th width="33%" style="width: 33.33%; border: 1px solid #c8c8d0; padding: 6px 8px; text-align: left; vertical-align: top; background-color: #f0edf9">Name</th></tr></thead>` +
	`<tbody><tr><td width="33%" style="width: 33.33%; border: 1px solid rgb(0, 0, 0); padding: 6px 8px; text-align: left; vertical-align: top; background-color: rgb(220, 252, 231); line-height: 2.4">Arif Rahman</td></tr></tbody></table>`

// Line spacing and tables made in the editor stay as written: in an email, a
// template, a signature, and an Outlook draft, reply or forward.
func TestLineSpacingAndTablesMadeInTheEditorAreKept(t *testing.T) {
	assert.Equal(t, spacedTable, SanitizeHTML(spacedTable))
	assert.Equal(t, spacedTable, SanitizeHTML(SanitizeHTML(spacedTable)), "again: a template used, a draft opened")
	assert.Equal(t, spacedTable, sanitizeOutlookHTML(spacedTable))
}

// A paragraph pasted from Word or Outlook says its margin on every side, and a
// browser keeps it as one margin when the menu changes one of them (the paste
// itself: web/e2e/email-spacing-tables.spec.ts).
func TestSpaceChangedOnAParagraphPastedFromWordIsKept(t *testing.T) {
	for _, message := range []string{
		`<p style="margin: 0in 0in 0px; font-size: 11pt; font-family: Calibri">Hi Mei,</p>`,  // Remove space after paragraph
		`<p style="margin: 0in 0in 12pt; font-size: 11pt; font-family: Calibri">Hi Mei,</p>`, // Add space after paragraph
	} {
		assert.Equal(t, message, SanitizeHTML(message))
		assert.Equal(t, message, sanitizeOutlookHTML(message))
	}
}

func TestSpacingAndTableWidthsTakeSafeValuesOnly(t *testing.T) {
	for _, bad := range []string{
		`<p style="margin-top: -400px">x</p>`, `<p style="margin-bottom: 9000px">x</p>`, `<p style="margin-top: calc(1px - 90em)">x</p>`,
		`<p style="line-height: expression(alert(1))">x</p>`, `<p style="line-height: url(https://x.example.test/a)">x</p>`,
		`<p style="position: fixed; top: 0; margin: -9px">x</p>`,
	} {
		assert.Equal(t, `<p>x</p>`, SanitizeHTML(bad), bad)
	}
	for _, bad := range []string{`width="400%"`, `width="9999px"`, `style="width: 5000px"`, `style="width: 101%"`, `style="width: calc(100% + 90em)"`, `style="margin-top: 12pt"`} {
		assert.Equal(t, `<table><tbody><tr><td>x</td></tr></tbody></table>`, SanitizeHTML(`<table `+bad+`><tbody><tr><td>x</td></tr></tbody></table>`), bad)
	}
}
