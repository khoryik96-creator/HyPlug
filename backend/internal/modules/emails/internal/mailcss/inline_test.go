package mailcss

import (
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/net/html"
)

func inlined(t *testing.T, body string, keep func(Decl) bool, css ...string) (string, bool) {
	t.Helper()
	doc, err := html.Parse(strings.NewReader(body))
	require.NoError(t, err)
	root := doc.FirstChild.LastChild
	ok := Inline(root, css, keep)
	var b strings.Builder
	for n := root.FirstChild; n != nil; n = n.NextSibling {
		require.NoError(t, html.Render(&b, n))
	}
	return b.String(), ok
}

func anyDecl(Decl) bool { return true }

func TestClassRulesAreWrittenOnTheElementsTheyStyle(t *testing.T) {
	for _, c := range []struct{ name, css, in, want string }{
		{"a class, before the element's own", `p.MsoNormal {margin:0cm; color:red}`, `<p class="MsoNormal" style="color:blue">x</p>`, `<p class="MsoNormal" style="margin: 0cm; color: blue">x</p>`},
		{"only the tag it names", `p.MsoNormal {margin:0cm}`, `<div class="MsoNormal">x</div>`, `<div class="MsoNormal">x</div>`},
		{"the more exact rule wins, wherever it is", `#a {color:red} .b {color:blue} p {color:green}`, `<p id="a" class="b">x</p><p class="b">y</p>`,
			`<p id="a" class="b" style="color: red">x</p><p class="b" style="color: blue">y</p>`},
		{"the later of two as exact", `.a {color:red} .b {color:blue}`, `<p class="b a">x</p>`, `<p class="b a" style="color: blue">x</p>`},
		{"important over the element's own, and written plainly", `.btn a {color:#fff !important}`, `<div class="btn"><a href="https://t.test" style="color:blue">x</a></div>`,
			`<div class="btn"><a href="https://t.test" style="color: #fff">x</a></div>`},
		{"inside, and directly inside", `.t td {padding:0} .t>p {margin:0}`, `<div class="t"><p>a</p><div><p>b</p></div><table><tbody><tr><td>c</td></tr></tbody></table></div>`,
			`<div class="t"><p style="margin: 0">a</p><div><p>b</p></div><table><tbody><tr><td style="padding: 0">c</td></tr></tbody></table></div>`},
		{"links that open, not a name to jump to", `a:link {color:#0563C1} a:hover {color:red}`, `<a href="https://t.test">x</a><a name="y">y</a>`,
			`<a href="https://t.test" style="color: #0563C1">x</a><a name="y">y</a>`},
		{"not what holds on narrow screens or by position", `@media (max-width:480px) {p {color:red}} p:first-child {color:red} [class*="x_"] {color:red}`, `<p class="x_a">x</p>`, `<p class="x_a">x</p>`},
		{"two classes both there", `.a.b {color:red}`, `<p class="a">x</p><p class="b a">y</p>`, `<p class="a">x</p><p class="b a" style="color: red">y</p>`},
		{"the unsafe is cleaned on the way", `.a {background:url(https://t.test/a); position:fixed}`, `<p class="a" style="position:fixed;top:0">x</p>`, `<p class="a">x</p>`},
	} {
		t.Run(c.name, func(t *testing.T) {
			got, ok := inlined(t, c.in, anyDecl, c.css)
			assert.True(t, ok)
			assert.Equal(t, c.want, got)
		})
	}
	got, _ := inlined(t, `<p class="a">x</p>`, func(d Decl) bool { return d.Name != "margin" }, `.a {margin:-9px; color:red}`)
	assert.Equal(t, `<p class="a" style="color: red">x</p>`, got, "only what the caller keeps")
}

// Each costs as much as its rules times its elements times what each look
// takes: minutes, when only the looks are counted.
func TestAMessageMadeToTakeForEverIsGivenUpOn(t *testing.T) {
	names := func(n int) string {
		var b strings.Builder
		for i := range n {
			b.WriteString(" c" + strconv.Itoa(i))
		}
		return b.String()
	}
	for _, c := range []struct {
		name, css, body string
		done            bool
	}{
		{"steps tried again and again", strings.Repeat(".a .a .a .a .a .a .b .a {color:red}\n", 2000),
			strings.Repeat("<div class=a>", 400) + strings.Repeat("<p class=a>x</p>", 3000) + strings.Repeat("</div>", 400), false},
		{"a very long class around the rest", strings.Repeat(".q .b {color:red}\n", 300), `<div class="` + strings.Repeat("z ", 100_000) + `">` + strings.Repeat("<p class=b>x</p>", 20_000) + "</div>", false},
		{"very many classes on one element", ".a {color:red}", `<p class="` + names(150_000) + `">x</p>`, true},
		{"very many attributes on a link around the rest", strings.Repeat("a:link .b {color:red}\n", 300), `<a` + names(100_000) + ` name=x>` + strings.Repeat("<b class=b>x</b>", 20_000) + "</a>", false},
		{"long rules on many elements", strings.Repeat(".b {"+strings.Repeat("color:red;", 200)+"}\n", 400), strings.Repeat("<p class=b>x</p>", 50_000), false},
	} {
		t.Run(c.name, func(t *testing.T) {
			began := time.Now()
			_, ok := inlined(t, c.body, anyDecl, c.css)
			assert.Equal(t, c.done, ok)
			assert.Less(t, time.Since(began), 20*time.Second)
		})
	}
	got, _ := inlined(t, `<p class="`+names(maxClasses-1)+` a">x</p>`, anyDecl, `.a {color:red}`)
	assert.Contains(t, got, `style="color: red"`)
}

func TestAFontListEndsInAKindOfFontEveryComputerHas(t *testing.T) {
	for in, want := range map[string]string{
		"":                     "",
		"Calibri":              "Calibri, sans-serif",
		"Calibri, sans-serif":  "Calibri, sans-serif",
		"Cambria":              "Cambria, serif",
		"Courier New":          "Courier New, monospace",
		"Wingdings":            "Wingdings",
		"Segoe UI Emoji":       `"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"`,
		`"Apple Color Emoji"`:  `"Apple Color Emoji"`,
		"Aptos, -apple-system": "Aptos, -apple-system, sans-serif",
	} {
		assert.Equal(t, want, Fonts(in), in)
	}
}
