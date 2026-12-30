package emails

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFieldsFillFromTheirTokensAndPlaceholders(t *testing.T) {
	values := map[string]string{
		"candidate.firstName": "Siti", "candidate.expectedSalary": "RM 12,000 per month", "job.title": "Auditor <Senior>",
	}
	f := FillFields("Dear [first NAME], for [Job title] {{candidate.firstName}} expects [Expected salary]; [Notice period] [optional] [x]", values, false)
	assert.Equal(t, "Dear Siti, for Auditor <Senior> Siti expects RM 12,000 per month; [Notice period] [optional] [x]", f.Text,
		"case does not matter; text in brackets that names no field is left alone")
	assert.Equal(t, []string{"[Notice period]"}, f.Missing)
	assert.True(t, f.Salary)

	h := FillFields("<p>[Job title]</p>", values, true)
	assert.Equal(t, "<p>Auditor &lt;Senior&gt;</p>", h.Text, "values are escaped in HTML")
	assert.False(t, h.Salary)
	assert.Contains(t, FillFields("{{interview.when}}", values, false).Missing, "[Interview time]")
}

func TestFormattedMessagesKeepOnlyWhatTheToolbarMakes(t *testing.T) {
	banner := "ebn_01jbz6w0m0k8q9x2r3s4t5v6w7"
	in := `<p style="text-align:center;color:#0055aa" onclick="x()">Hi <b>Ms Tan</b><script>alert(1)</script></p>` +
		`<img src="https://tracker.example/p.gif"><img data-banner-id="` + banner + `" src="blob:http://app/1" alt="banner">` +
		`<a href="javascript:alert(1)">bad</a> <a href="https://hire.example/job">job</a><iframe src="x"></iframe>`
	out := SanitizeHTML(in)
	assert.NotContains(t, out, "script")
	assert.NotContains(t, out, "onclick")
	assert.NotContains(t, out, "tracker.example", "no image loads from elsewhere")
	assert.NotContains(t, out, "blob:")
	assert.NotContains(t, out, "javascript")
	assert.NotContains(t, out, "iframe")
	assert.Contains(t, out, `text-align: center`)
	assert.Contains(t, out, `data-banner-id="`+banner+`"`)
	assert.Contains(t, out, `href="https://hire.example/job"`)
	assert.Equal(t, []string{banner}, BannerIDs(out+out))
	assert.Contains(t, WithBannerCIDs(out), `src="cid:`+banner+`"`)
}

func TestThePlainTextVersion(t *testing.T) {
	text := TextFromHTML(`<p>Dear <b>Ms</b> Tan,</p><p>Please find:</p><ul><li>Siti's CV</li><li>Her notice: 1 month</li></ul>` +
		`<ol><li>First</li><li>Second</li></ol><div>See <a href="https://hire.example/j">the job</a><br>Thanks</div>`)
	assert.Equal(t, "Dear Ms Tan,\n\nPlease find:\n\n- Siti's CV\n- Her notice: 1 month\n\n1. First\n2. Second\n\nSee the job (https://hire.example/j)\nThanks", text)
}

func TestHowFieldsAreWritten(t *testing.T) {
	maximum := "14000.00"
	assert.Equal(t, "RM 9,500 per month", FormatSalary("9500.00", "MYR", "month"))
	assert.Equal(t, "SGD 120,000.50 per year", FormatSalary("120000.50", "SGD", "year"))
	assert.Equal(t, "RM 12,000 – 14,000 per month", FormatRange("12000.00", &maximum, "MYR", "month"))
	assert.Equal(t, "Immediate", FormatNotice(0, "month"))
	assert.Equal(t, "2 weeks", FormatNotice(2, "week"))
	rpt, pr := "rp_t", "permanent_resident"
	assert.Equal(t, "Expat (RP-T)", FormatWorkAuthorization("expat_eligible", &rpt))
	assert.Equal(t, "Permanent resident", FormatWorkAuthorization("expat_eligible", &pr))
	assert.Equal(t, "Needs an employment pass", FormatWorkAuthorization("requires_visa", nil))
}

// The toolbar's indent (as browsers write it) survives saving a template.
func TestIndentedTextIsKept(t *testing.T) {
	out := SanitizeHTML(`<blockquote style="margin: 0 0 0 40px; border: none; padding: 0px;"><p>Indented</p></blockquote><div style="margin-left: 40px;">Also</div>`)
	assert.Contains(t, out, "<blockquote")
	assert.Contains(t, out, "Indented")
	assert.Contains(t, out, `style="margin-left: 40px"`)
}

func TestATableOfCandidatesKeepsItsLines(t *testing.T) {
	in := `<table style="border-collapse:collapse"><tr><th style="border:1px solid #c8c8d0;padding:6px 8px;text-align:left;vertical-align:top;background:#f0edf9">Candidate</th>` +
		`<td style="border:1px solid #c8c8d0;padding:6px 8px;position:fixed"><span data-field="candidate.expectedSalary">RM 9,000</span></td></tr></table>`
	out := SanitizeHTML(in)
	assert.Contains(t, out, `border-collapse: collapse`)
	assert.Contains(t, out, `border: 1px solid #c8c8d0`)
	assert.Contains(t, out, `padding: 6px 8px`)
	assert.Contains(t, out, `vertical-align: top`)
	assert.NotContains(t, out, "position", "only the table's own styles")
	assert.True(t, ShowsSalaryField(out))
	assert.Equal(t, "Candidate  RM 9,000", TextFromHTML(out))
}

// A table as Outlook gives a sent message back (1.228.1): each cell's lines one side at a time
// (top and left "none", bottom and right drawn), in a reply, a forward and a message saved.
func TestATablesLinesKeptOneSideAtATime(t *testing.T) {
	in := `<table border=1 cellspacing=0 cellpadding=0 style="border-collapse:collapse;border:none"><tr>` +
		`<td width=120 style="width:90.0pt;border:solid #C8C8D0 1.0pt;padding:4.5pt 6.0pt">A</td>` +
		`<td style="border:solid #C8C8D0 1.0pt;border-left:none;padding:4.5pt 6.0pt">B</td></tr><tr>` +
		`<td style="border-top:none;border-left:none;border-bottom:solid #C8C8D0 1.0pt;border-right:solid #C8C8D0 1.0pt;padding:4.5pt 6.0pt">D</td>` +
		`<td style="border-color:#C8C8D0;border-style:solid;border-width:0 1px 1px 0;border-right:url(x)">E</td></tr></table>`
	for _, out := range []string{SanitizeHTML(in), sanitizeOutlookHTML(in)} {
		assert.Contains(t, out, `<td style="border: solid #C8C8D0 1.0pt; border-left: none; padding: 4.5pt 6.0pt">B</td>`)
		assert.Contains(t, out, `<td style="border-top: none; border-left: none; border-bottom: solid #C8C8D0 1.0pt; border-right: solid #C8C8D0 1.0pt; padding: 4.5pt 6.0pt">D</td>`,
			"a cell inside keeps its lines")
		assert.Contains(t, out, `border-color: #C8C8D0; border-style: solid; border-width: 0 1px 1px 0">E</td>`)
		assert.NotContains(t, out, "url(", "a line draws, never loads")
	}
}

// A column resized in the message keeps its width in the email sent (1.141.0).
func TestATablesResizedColumnKeepsItsWidth(t *testing.T) {
	in := `<table style="border-collapse:collapse"><tr><th style="border:1px solid #c8c8d0;width:180px;min-width:180px" width="180">Notice period</th>` +
		`<td style="width:180px;height:400px" width="180px;x">Immediate</td></tr></table><p style="width:900px">Hi</p>`
	out := SanitizeHTML(in)
	assert.Contains(t, out, `<th style="border: 1px solid #c8c8d0; width: 180px" width="180">`)
	assert.Contains(t, out, `<td style="width: 180px">Immediate</td>`, "a width only: not height, nor a width attribute that is not a number")
	assert.NotContains(t, out, "min-width", "holds a column in the editor only (tableResize.ts): the email may be read in a narrower window")
	assert.Contains(t, out, `<p>Hi</p>`, "only a table's cells take a width")
}

// A table pasted from another email keeps its cells across columns or rows (1.208.1), in a
// message and in an Outlook draft; only as a small number.
func TestAPastedTableKeepsCellsAcrossColumnsAndRows(t *testing.T) {
	in := `<table><tr><th colspan="2" rowspan="1">Daniel Tan</th></tr><tr><td colspan="0">a</td><td rowspan="2;x">b</td></tr></table>`
	for _, out := range []string{SanitizeHTML(in), sanitizeOutlookHTML(in)} {
		assert.Contains(t, out, `<th colspan="2" rowspan="1">Daniel Tan</th>`)
		assert.Contains(t, out, `<td>a</td><td>b</td>`, "not a span of 0, nor one that is not a number")
	}
}

// The salary table's header shading survives saving and sending (1.208.2): written as
// background-color now, and as the background shorthand (how it was written before, and how
// Outlook may give a message back) only when it is a plain colour, and only on a table. A draft
// keeps the shading of the message it quotes too, wherever it is; never a picture.
func TestATablesHeaderShadingIsKept(t *testing.T) {
	in := `<table style="border-collapse:collapse;background:white"><tr><th style="border:1px solid #c8c8d0;background:#f0edf9">Candidate</th>` +
		`<th style="background-color:#f0edf9">Notice period</th><td style="background:RGB(240, 237, 249)">a</td>` +
		`<td style="background:url(https://x.example.test/a.png)">b</td><td style="background:#fff url(https://x.example.test/b.png)">c</td>` +
		`<td style="background:linear-gradient(red, blue)">d</td><td style="background:#f0edf9;background-image:url(https://x.example.test/c.png)">e</td></tr></table>` +
		`<p style="background:#f0edf9">Hi</p>`
	for _, out := range []string{SanitizeHTML(in), sanitizeOutlookHTML(in)} {
		assert.Contains(t, out, `<table style="border-collapse: collapse; background: white">`)
		assert.Contains(t, out, `<th style="border: 1px solid #c8c8d0; background: #f0edf9">Candidate</th>`)
		assert.Contains(t, out, `<th style="background-color: #f0edf9">Notice period</th>`)
		assert.Contains(t, out, `<td style="background: RGB(240, 237, 249)">a</td><td>b</td>`)
		assert.Contains(t, out, `<td style="background: #f0edf9">e</td>`)
		assert.NotContains(t, out, "url(")
	}
	message, draft := SanitizeHTML(in), sanitizeOutlookHTML(in)
	assert.Contains(t, message, `<td>b</td><td>c</td><td>d</td>`, "a colour only: never a picture or a gradient")
	assert.Contains(t, message, `<p>Hi</p>`, "only a table and its cells take the shorthand")
	assert.Contains(t, draft, `<td style="background: #fff">c</td><td style="background: linear-gradient(red, blue)">d</td>`, "the colour under a picture, and a shade")
	assert.Contains(t, draft, `<p style="background: #f0edf9">Hi</p>`, "highlighted words in the quoted message")
}
