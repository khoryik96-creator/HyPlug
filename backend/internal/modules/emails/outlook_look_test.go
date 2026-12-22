package emails

import (
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// Messages as each app writes them (names and text made up), and what must
// be left of them for HyPlug to show them as Outlook does: read, and quoted
// in a reply or forward (where a style block's rules go on the elements).
var writtenBy = map[string]struct {
	raw           string
	shown, quoted []string
}{
	"Outlook on Windows (Word), with a table from Excel": {
		raw: `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name=Generator content="Microsoft Word 15 (filtered medium)">
<!--[if !mso]><style>v\:* {behavior:url(#default#VML);}</style><![endif]--><style><!--
 /* Font Definitions */
@font-face
	{font-family:"Cambria Math";
	panose-1:2 4 5 3 5 4 6 3 2 4;}
 /* Style Definitions */
p.MsoNormal, li.MsoNormal, div.MsoNormal
	{margin:0cm;
	font-size:11.0pt;
	font-family:"Calibri",sans-serif;}
@page WordSection1
	{size:612.0pt 792.0pt;}
@list l0:level1
	{mso-level-text:\F0B7;}
--></style><!--[if gte mso 9]><xml><o:shapedefaults v:ext="edit" spidmax="1026" /></xml><![endif]--></head>
<body lang=EN-MY link="#0563C1" vlink="#954F72" style='word-wrap:break-word'><div class=WordSection1>
<p class=MsoNormal>Hi Dana,<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p>
<table class=MsoNormalTable border=0 cellspacing=0 cellpadding=0 style='width:698.0pt;border-collapse:collapse'><tr style='height:26.0pt'>
<td width=82 valign=bottom style='width:62.0pt;border:solid windowtext 1.0pt;mso-border-alt:solid windowtext .5pt;background:#BFBFBF;padding:0cm 5.4pt 0cm 5.4pt;height:26.0pt'>
<p class=MsoNormal align=center style='text-align:center'><b><span style='font-size:10.0pt;font-family:"Arial",sans-serif;color:black;mso-fareast-language:EN-MY'>Name<o:p></o:p></span></b></p></td>
<td style='border-top:1.0pt solid windowtext;border-left:none;background:#FFC000;color:windowtext'>Programming</td></tr></table>
<p class=MsoNormal><span style='font-family:"Segoe UI Emoji",sans-serif'>&#128577;</span></p></div></body></html>`,
		shown: []string{
			`p.MsoNormal, li.MsoNormal, div.MsoNormal { margin: 0cm; font-size: 11.0pt; font-family: "Calibri", sans-serif }`,
			`a:link { color: #0563C1 }`, `<body style="word-wrap: break-word">`, `<p class="MsoNormal">Hi Dana,</p>`, `cellspacing="0" cellpadding="0"`,
			`width: 62.0pt; border: solid black 1.0pt; background: #BFBFBF; padding: 0cm 5.4pt 0cm 5.4pt; height: 26.0pt`,
			`font-size: 10.0pt; font-family: "Arial", sans-serif; color: black`,
			`border-top: 1.0pt solid black; border-left: none; background: #FFC000; color: black`,
			`font-family: "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`,
		},
		quoted: []string{
			`<p style="margin: 0cm; font-size: 11.0pt; font-family: "Calibri", sans-serif">Hi Dana,</p>`,
			`width: 62.0pt; border: solid black 1.0pt; background: #BFBFBF; padding: 0cm 5.4pt 0cm 5.4pt; height: 26.0pt`,
			`<p align="center" style="margin: 0cm; font-size: 11.0pt; font-family: "Calibri", sans-serif; text-align: center">`,
			`border-top: 1.0pt solid black; border-left: none; background: #FFC000; color: black`, `cellspacing="0" cellpadding="0"`,
			`font-family: "Segoe UI Emoji", sans-serif`,
		},
	},
	"Outlook on the web, with cells copied from Excel": {
		raw: `<html><head><style type="text/css" style="display:none;"> P {margin-top:0;margin-bottom:0;} </style></head><body dir="ltr">
<div class="elementToProof" style="font-family: Aptos, Aptos_EmbeddedFont, Aptos_MSFontService, Calibri, Helvetica, sans-serif; font-size: 12pt; color: rgb(0, 0, 0);">Hi Dana,</div><p>The ratings.</p>
<style><!--table
	{mso-displayed-decimal-separator:"\.";}
td
	{padding-top:1px;
	font-family:Calibri, sans-serif;
	mso-number-format:General;
	white-space:nowrap;}
.x_xl66
	{font-weight:700;
	border:.5pt solid windowtext;
	background:#FFC000;
	mso-pattern:black none;}
--></style><table border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse; width:705pt"><colgroup><col width="82" style="width:62pt"></colgroup>
<tr height="35" style="height:26.0pt"><td class="x_xl66" width="82" style="border-left:none; width:62pt">Name</td></tr></table>
<table style="border-width:medium; border-style:none"><tr><td style="border-width:medium 1pt 1pt medium; border-style:none solid solid none; border-color:currentcolor windowtext windowtext currentcolor">1</td></tr></table></body></html>`,
		shown: []string{
			`P { margin-top: 0; margin-bottom: 0 }`, `font-family: Aptos, Aptos_EmbeddedFont, Aptos_MSFontService, Calibri, Helvetica, sans-serif; font-size: 12pt; color: rgb(0, 0, 0)`,
			`td { padding-top: 1px; font-family: Calibri, sans-serif; white-space: nowrap }`, `.x_xl66 { font-weight: 700; border: .5pt solid black; background: #FFC000 }`,
			`<td class="x_xl66"`, `<col width="82" style="width: 62pt"/>`, `border-style: none solid solid none; border-color: currentcolor black black currentcolor`, `<body dir="ltr">`,
		},
		quoted: []string{
			`<p style="margin-top: 0; margin-bottom: 0">The ratings.</p>`,
			`<td width="82" style="padding-top: 1px; font-family: Calibri, sans-serif; white-space: nowrap; font-weight: 700; border: .5pt solid black; background: #FFC000; border-left: none; width: 62pt">Name</td>`,
			`border-width: medium 1pt 1pt medium; border-style: none solid solid none; border-color: currentcolor black black currentcolor`,
		},
	},
	"Gmail": {
		raw: `<div dir="ltr"><div class="gmail_default" style="font-family:arial,helvetica,sans-serif;color:#0b5394">Thanks Dana<span style="background-color:rgb(255,242,204)">, noted</span></div></div><br>
<div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">On Mon, 14 Dec 2026 at 09:12, Dana Lim &lt;<a href="mailto:dana.lim@agency.example">dana.lim@agency.example</a>&gt; wrote:<br></div>
<blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">Hello</blockquote></div>`,
		shown:  []string{`font-family: arial, helvetica, sans-serif; color: #0b5394`, `background-color: rgb(255,242,204)`, `margin: 0px 0px 0px 0.8ex; border-left: 1px solid rgb(204,204,204); padding-left: 1ex`},
		quoted: []string{`font-family: arial, helvetica, sans-serif; color: #0b5394`, `background-color: rgb(255,242,204)`, `margin: 0px 0px 0px 0.8ex; border-left: 1px solid rgb(204,204,204); padding-left: 1ex`},
	},
	"Apple Mail": {
		raw: `<html aria-label="message body"><head><meta http-equiv="content-type" content="text/html; charset=utf-8"></head><body style="overflow-wrap: break-word; -webkit-nbsp-mode: space; line-break: after-white-space; background: #fffbe6;">` +
			`<span style="caret-color: rgb(0, 0, 0); font-family: HelveticaNeue; font-size: 14px; letter-spacing: normal; -webkit-text-stroke-width: 0px;">Hi Dana</span><br><blockquote type="cite" style="margin: 0 0 0 .8em">Hello</blockquote></body></html>`,
		shown:  []string{`<body style="overflow-wrap: break-word; background: #fffbe6">`, `font-family: HelveticaNeue, sans-serif; font-size: 14px; letter-spacing: normal`, `margin: 0 0 0 .8em`},
		quoted: []string{`font-family: HelveticaNeue; font-size: 14px; letter-spacing: normal`, `margin: 0 0 0 .8em`},
	},
	"a newsletter": {
		raw: `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd"><html><head><!--[if mso]><style>.h1 {font-family: Arial !important;}</style><![endif]--><style type="text/css">
@import url('https://fonts.example.test/css?family=Lato');
.h1{font-family:Georgia,'Times New Roman',serif;margin:0 0 12px 0} .btn a{background:#0b6e4f url(https://img.example.test/btn.png) repeat-x;color:#ffffff !important}
@media only screen and (max-width:480px){.col{display:block !important;width:100% !important}}
@media (prefers-color-scheme: dark){.h1{color:#eee !important}}</style></head><body class="shell" bgcolor="eef2f7" text="#33475b">
<h1 class="h1">Four roles</h1><table bgcolor="#ffffff"><tr><td class="col btn"><a href="https://northwind.example/roles">See</a></td></tr></table></body></html>`,
		shown: []string{
			`body { background-color: #eef2f7; color: #33475b }`, `.h1 { font-family: Georgia, "Times New Roman", serif; margin: 0 0 12px 0 }`, `.btn a { background: #0b6e4f; color: #ffffff !important }`,
			`@media only screen and (max-width:480px) { .col { display: block !important; width: 100% !important } }`, `<body class="shell">`, `bgcolor="#ffffff"`,
		},
		quoted: []string{`<h1 style="font-family: Georgia, "Times New Roman", serif; margin: 0 0 12px 0">Four roles</h1>`, `style="background: #0b6e4f; color: #ffffff"`, `bgcolor="#ffffff"`},
	},
}

func TestAMessageKeepsTheLookEachAppGaveIt(t *testing.T) {
	for name, c := range writtenBy {
		t.Run(name, func(t *testing.T) {
			shown, _ := readableHTML(c.raw, nil)
			quoted := sanitizeOutlookHTML(c.raw)
			for _, want := range c.shown {
				assert.Contains(t, plainQuotes.Replace(shown), want, "read")
			}
			for _, want := range c.quoted {
				assert.Contains(t, plainQuotes.Replace(quoted), want, "quoted in a reply")
			}
			for _, out := range []string{shown, quoted} {
				assertHarmless(t, out)
				assert.NotRegexp(t, `(?i)mso-|windowtext|font-face|@page|@list|<o:p|<xml|\[if`, out, "nothing only Office reads")
			}
			assert.NotContains(t, quoted, "class=")
			assert.Equal(t, quoted, sanitizeOutlookHTML(quoted), "saved again, a draft stays as it is")
		})
	}
}

var plainQuotes = strings.NewReplacer("&#34;", `"`)

// assertHarmless: nothing loads, runs, leaves its place or closes a style block.
func assertHarmless(t *testing.T, out string) {
	t.Helper()
	assert.NotRegexp(t, `(?i)url\(|image-set|@import|@font-face|expression|javascript:|behavi|-moz-binding|<script|<svg|<link|<object|<iframe|\son[a-z]+=`, out)
	assert.NotRegexp(t, `(?i)position\s*:|z-index|(?:^|[;{"\s])(?:top|left|right|bottom|inset)\s*:|transform\s*:|filter\s*:|attr\(|var\(|calc\(|[0-9]d?vh`, out)
	assert.NotRegexp(t, `\ssrc="https?:`, out)
	assert.Equal(t, strings.Count(out, "<style>"), strings.Count(out, "</style"))
	assert.LessOrEqual(t, strings.Count(out, "<style>"), 1)
}

func TestAHostileMessageCannotLoadRunOrLeaveItsFrame(t *testing.T) {
	for name, raw := range map[string]string{
		"a style element closed inside a string":   `<style>p{font-family:"</style><script>steal()</script><style>"} .a{color:red}</style><p class="a">x</p>`,
		"comment marks inside each other":          "<style><!<!---->-- .a{color:red} --<!---->> </sty<!---->le><script>steal()</script></style><p class=a>x</p>",
		"an address spelled with escapes":          `<style>.a{background:\75\72\6c(https://t.test/a)} .a{background:u\rl(//t.test/a)} @\69mport "https://t.test/b";</style><p class="a" style="background:\000075rl(https://t.test/c)">x</p>`,
		"an address split by a comment":            `<style>.a{background:u/**/rl(https://t.test/a)}</style><p class="a" style="background:url/**/(https://t.test/c)">x</p>`,
		"other ways to load":                       `<style>.a{background:image-set("https://t.test/a" 1x);cursor:url(https://t.test/a),auto;content:url(https://t.test/a)} @import url(https://t.test/i.css) screen; @font-face{font-family:x;src:url(https://t.test/f)}</style><p class="a" style="background-image:-webkit-image-set(url(https://t.test/a) 1x);list-style-image:url(https://t.test/a)">x</p>`,
		"laid over the page":                       `<style>.a{position:fixed;top:0;left:0;z-index:99999;width:100vw;height:100vh}</style><div class="a" style="position:absolute;inset:0;transform:scale(9);margin:0">x</div>`,
		"what only an old browser runs":            `<style>.a{width:expression(steal());behavior:url(#x);-moz-binding:url(https://t.test/a)}</style><p class="a" style="width:exp/**/ression(steal())">x</p>`,
		"text read from the page":                  `<style>.a::before{content:attr(data-x)} [data-x^="a"]{background:url(https://t.test/a)}</style><p class="a" data-x="abc">x</p>`,
		"styles in a drawing":                      `<svg><style><img src=x onerror=steal()></style></svg><math><style>.a{background:url(https://t.test/a)}</style></math><p>x</p>`,
		"a body tag of its own":                    `<body style="background:url(https://t.test/a);position:fixed" class='a"><script>steal()</script>' onload="steal()" background="https://t.test/a" bgcolor="red;background:url(https://t.test/a)"><p>x</p></body>`,
		"a table's picture":                        `<table background="https://t.test/a"><tr><td background="https://t.test/a" style="background:#fff url('https://t.test/a')">x</td></tr></table>`,
		"a style block for one media, with a trap": `<style media="screen){} @import url(https://t.test/a);">.a{color:red}</style><p class="a">x</p>`,
	} {
		t.Run(name, func(t *testing.T) {
			shown, _ := readableHTML(raw, nil)
			quoted := sanitizeOutlookHTML(raw)
			for _, out := range []string{shown, quoted, SanitizeHTML(raw)} {
				// The words of an attribute's name in quotes are text, not a tag.
				assertHarmless(t, regexp.MustCompile(`class="[^"]*"`).ReplaceAllString(out, ""))
				assert.Contains(t, out, "x")
			}
			assert.NotRegexp(t, `opacity|overflow|flex`, quoted, "a draft is on HyPlug's own page")
		})
	}
}

// Nothing in a draft may draw over what is beside it: it is edited on HyPlug's own page.
func TestADraftDrawsOverNothing(t *testing.T) {
	out := sanitizeOutlookHTML(`<style>.a{margin-top:-900px}</style><p class="a" style="margin:0 -99px;letter-spacing:-9px;text-indent:-18.0pt;float:left;display:none">x</p>` +
		`<p style="text-indent:-9999px;max-height:0;visibility:hidden">y</p>`)
	assert.Equal(t, `<p style="text-indent: -18.0pt">x</p><p>y</p>`, out)
}

func TestAVeryLargeMessageKeepsWhatFits(t *testing.T) {
	raw := `<style>p.MsoNormal {margin:0cm; font-size:11.0pt; font-family:"Calibri",sans-serif; color:windowtext}</style>` + strings.Repeat(`<p class="MsoNormal">Hi</p>`, maxDraftHTML/60)
	quoted := sanitizeOutlookHTML(raw)
	assert.LessOrEqual(t, len(quoted), maxDraftHTML, "short enough to edit here still, with less of its formatting")
	assert.Contains(t, quoted, "<p>Hi</p>")
	shown, _ := readableHTML(`<style>`+strings.Repeat(".a{color:red}\n", 200_000)+`</style><p class="a">x</p>`, nil)
	assert.Less(t, len(shown), readingStyleLimit+100)
	assert.True(t, strings.HasSuffix(shown, `}</style><p class="a">x</p>`), "cut at the end of a rule")
}
