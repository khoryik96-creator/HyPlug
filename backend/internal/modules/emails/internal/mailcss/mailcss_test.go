package mailcss

import (
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

const all = 1 << 20

// Values as Word, Excel, Outlook on the web, Gmail and Apple Mail write them.
func TestTheStylesMailAppsWriteAreKept(t *testing.T) {
	for _, c := range []struct{ name, in, want string }{
		{"Word's border", `border:solid windowtext 1.0pt`, `border: solid black 1.0pt`},
		{"Word's border, one side", `border:none;border-bottom:solid windowtext 1.0pt;mso-border-alt:solid windowtext .5pt`, `border: none; border-bottom: solid black 1.0pt`},
		{"Word's side first", `border-top:1.0pt solid windowtext`, `border-top: 1.0pt solid black`},
		{"Excel's border", `border:.5pt solid windowtext`, `border: .5pt solid black`},
		{"Word's automatic colour", `border:solid auto 1.0pt`, `border: solid black 1.0pt`},
		{"Outlook on the web's borders", `border-width:medium 1pt 1pt medium;border-style:none solid solid none;border-color:currentcolor windowtext windowtext currentcolor`,
			`border-width: medium 1pt 1pt medium; border-style: none solid solid none; border-color: currentcolor black black currentcolor`},
		{"one side at a time", `border-bottom-color:rgb(1, 2, 3);border-bottom-width:1px;border-bottom-style:solid`,
			`border-bottom-color: rgb(1, 2, 3); border-bottom-width: 1px; border-bottom-style: solid`},
		{"shading", `background:#FFC000;mso-shading:white`, `background: #FFC000`},
		{"shading, all its parts", `background:#ffc000 none repeat scroll 0% 0%`, `background: #ffc000`},
		{"white as the window", `background:window;color:windowtext`, `background: white; color: black`},
		{"highlighted words", `background:yellow;mso-highlight:yellow`, `background: yellow`},
		{"a picture over a colour", `background:#0b6e4f url(https://t.test/a.png) no-repeat`, `background: #0b6e4f`},
		{"a header's shade", `background:linear-gradient(90deg,#17324d 0%,rgb(1,2,3))`, `background: linear-gradient(90deg, #17324d 0%, rgb(1,2,3))`},
		{"a quoted font", `font-family:"Arial",sans-serif`, `font-family: "Arial", sans-serif`},
		{"new Outlook's fonts", `font-family: Aptos, Aptos_EmbeddedFont, Aptos_MSFontService, Calibri, Helvetica, sans-serif`,
			`font-family: Aptos, Aptos_EmbeddedFont, Aptos_MSFontService, Calibri, Helvetica, sans-serif`},
		{"a font in Chinese", `font-family:'微软雅黑',sans-serif`, `font-family: "微软雅黑", sans-serif`},
		{"a list's bullet", `font:7.0pt "Times New Roman"`, `font: 7.0pt "Times New Roman", serif`},
		{"the font, all in one", `font:italic bold 12px/1.5 Georgia, serif`, `font: italic bold 12px/1.5 Georgia, serif`},
		{"emoji on every computer", `font-family:"Segoe UI Emoji",sans-serif`, `font-family: "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`},
		{"a font on its own", `font-family:Calibri`, `font-family: Calibri, sans-serif`},
		{"Word's spacing", `margin:0cm;margin-bottom:.0001pt;margin-left:-5.4pt;text-indent:-18.0pt;mso-list:l0 level1 lfo1`,
			`margin: 0cm; margin-bottom: .0001pt; margin-left: -5.4pt; text-indent: -18.0pt`},
		{"Word's cell", `width:62.0pt;padding:0cm 5.4pt 0cm 5.4pt;height:26.0pt`, `width: 62.0pt; padding: 0cm 5.4pt 0cm 5.4pt; height: 26.0pt`},
		{"line heights", `line-height:107%;mso-line-height-rule:exactly;line-height:normal`, `line-height: 107%; line-height: normal`},
		{"Excel's cell", `white-space:nowrap;vertical-align:bottom;text-align:general;mso-number-format:"\@"`, `white-space: nowrap; vertical-align: bottom`},
		{"Gmail's quote", `margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex`,
			`margin: 0px 0px 0px 0.8ex; border-left: 1px solid rgb(204,204,204); padding-left: 1ex`},
		{"Apple Mail's text", `caret-color: rgb(0, 0, 0); letter-spacing: normal; text-decoration: none; -webkit-text-stroke-width: 0px`, `letter-spacing: normal; text-decoration: none`},
		{"text copied from a chat in today's Chrome", `white-space-collapse:preserve;text-wrap-mode:wrap;margin-block:0px;margin-block-start:-2px;padding-inline-start:40px`,
			`white-space-collapse: preserve; text-wrap-mode: wrap; margin-block: 0px; margin-block-start: -2px; padding-inline-start: 40px`},
		{"a card laid out from top to bottom", `display:flex;flex-direction:column;gap:8px 1em;align-items:center;justify-content:space-between;flex-wrap:wrap;flex:1 1 auto;order:-1`,
			`display: flex; flex-direction: column; gap: 8px 1em; align-items: center; justify-content: space-between; flex-wrap: wrap; flex: 1 1 auto; order: -1`},
		{"a line only seen in a list of messages", `max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all`, `max-height: 0; max-width: 0; opacity: 0; overflow: hidden`},
		{"a long line cut off", `overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.36`, `overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .36`},
		{"important", `color:#ffffff !important`, `color: #ffffff !important`},
		{"an escape that is only a letter", `color:\72 ed`, `color: red`},
		{"a comment inside", `color:/* x */red`, `color: red`},
	} {
		t.Run(c.name, func(t *testing.T) { assert.Equal(t, c.want, Attribute(c.in)) })
	}
}

// Each one alone, among good ones: it goes and they stay.
var hostile = []string{
	`background:url(https://t.test/a.gif)`, `background:URL("https://t.test/a.gif")`, `background:u\72l(https://t.test/a)`, `background:\75rl(https://t.test/a)`,
	`background:\000075\000072\00006c(https://t.test/a)`, `background:u/**/rl(https://t.test/a)`, `background:url(https://t.test/a;color:red)`,
	`background-image:url(https://t.test/a)`, `background-image:image-set("https://t.test/a" 1x)`, `background:-webkit-image-set(url(https://t.test/a) 1x)`,
	`background-image:linear-gradient(red, url(https://t.test/a))`, `background-image:cross-fade(url(https://t.test/a), red)`, `background:attr(data-x)`, `background:src("https://t.test/a")`,
	`border:1px solid url(https://t.test/a)`, `border-image:url(https://t.test/a) 30`, `list-style:url(https://t.test/a)`, `list-style-image:url(https://t.test/a)`,
	`cursor:url(https://t.test/a),auto`, `content:url(https://t.test/a)`, `content:"x"`, `filter:url(https://t.test/a#b)`, `mask:url(https://t.test/a)`, `src:url(https://t.test/a)`,
	`width:expression(alert(1))`, `width:exp/**/ression(alert(1))`, `behavior:url(#default#VML)`, `-moz-binding:url(https://t.test/a)`, `color:javascript:alert(1)`,
	`position:fixed`, `position:absolute`, `pos\69tion:fixed`, `z-index:9999`, `top:0`, `left:0`, `inset:0`, `transform:scale(9)`, `clip-path:circle(0)`, `opacity:-1`, `opacity:attr(x)`, `overflow:url(https://t.test/a)`,
	`flex-direction:fixed`, `flex:var(--x)`, `gap:-9px`, `order:99999`, `justify-content:url(https://t.test/a)`, `white-space-collapse:"x"`,
	`animation:x 1s`, `transition:all 1s`, `--x:url(https://t.test/a)`, `width:var(--x)`, `width:calc(100vh + 1px)`, `height:100vh`, `min-height:100dvh`, `width:env(safe-area)`,
	`font-family:</style><script>x()</script>`, `font-family:"</style><script>x()</script>"`, `font-family:"\3c /style\3e "`, `color:red</style>`, `font-family:"a\"b}"`, `color:"red"`,
	`font:12px url(https://t.test/a)`, `width:99999999999px`, `color:rgb(1,2,3`, `color:#12`, `margin:1px 2px 3px 4px 5px`, `color:red blue`, `color:`,
}

var unsafe = regexp.MustCompile(`(?i)url|https?:|//|image-set|expression|behavi|binding|script|import|font-face|content|position|fixed|absolute|z-index|attr\(|var\(|calc|\dd?vh|[<\\@]`)

func TestNothingThatLoadsRunsOrLeavesItsPlaceIsKept(t *testing.T) {
	for _, bad := range hostile {
		got := Attribute(bad)
		assert.NotRegexp(t, unsafe, got, bad)
		assert.Empty(t, got, bad)
		sheet := Sheet("<!--\np.a {margin:0cm; "+bad+"}\n.b {color:red}\n-->", "", all)
		assert.NotRegexp(t, unsafe, sheet, bad)
		assert.True(t, strings.HasPrefix(sheet, "p.a { margin: 0cm }"), "%s: the rule's other style stays: %s", bad, sheet)
	}
}

func TestAStyleBlockKeepsItsRulesWhenOneIsRefused(t *testing.T) {
	for _, c := range []struct{ name, in, want string }{
		{"Word's and Excel's comment marks", "<!--\n /* Style Definitions */\np.MsoNormal, li.MsoNormal\n\t{mso-style-priority:99;\n\tmargin:0cm;}\n-->", "p.MsoNormal, li.MsoNormal { margin: 0cm }"},
		{"Excel's first rule, right after the mark", "<!--table\n\t{mso-displayed-decimal-separator:\"\\.\";}\ntd {color:black}\n.xl65 {border:.5pt solid windowtext}-->",
			"td { color: black }\n.xl65 { border: .5pt solid black }"},
		{"fonts, pages and lists", `@font-face {font-family:Calibri;panose-1:2 15 5 2 2 2 4 3 2 4;} @page WordSection1 {size:612.0pt 792.0pt;} @list l0:level1 {mso-level-text:\F0B7;} ol {margin-bottom:0cm;}`,
			"ol { margin-bottom: 0cm }"},
		{"what loads", `@import url("https://t.test/x.css"); @import 'https://t.test/y.css'; @charset "utf-8"; @\69mport "z"; p {color:red}`, "p { color: red }"},
		{"a font from the web", `@font-face {font-family:x;src:url(https://t.test/x.woff2)} p {color:red}`, "p { color: red }"},
		{"what only Outlook on Windows reads", "<!--[if gte mso 9]>.a {color:red}<![endif]--> .b {color:blue}", ".b { color: blue }"},
		{"what every other app reads", "<!--[if !mso]><!-->.a {color:red}<!--<![endif]--><![if !mso]>.b {color:blue}<![endif]>", ".a { color: red }\n.b { color: blue }"},
		{"marks in marks", "<!<!---->--p {color:red} <!-- .b {color:blue} --> -->", ".b { color: blue }"},
		{"Outlook on the web's names", `.x_xl65 {color:red} [class*="x_"] {color:blue} div[class="x_a"], p:first-child {margin:0}`,
			".x_xl65 { color: red }\n[class*=\"x_\"] { color: blue }\ndiv[class=\"x_a\"], p:first-child { margin: 0 }"},
		{"one selector not understood", `.sm\:w, a:link, p::before, #a>b, .c {color:red}`, "a:link, #a>b, .c { color: red }"},
		{"narrow screens", `@media only screen and (max-width:480px) {.col {width:100% !important; position:fixed}} @media (prefers-color-scheme: dark) {p {color:#eee}} @media print {p {color:red}} @supports (display:grid) {p {color:red}}`,
			"@media only screen and (max-width:480px) { .col { width: 100% !important } }"},
		{"a style closing its element", `p {color:red} </style><script>x()</script> .b {color:blue} .c {color:red}`, "p { color: red }\n.c { color: red }"},
		{"a string that holds a brace", `p {font-family:"}</style>"; color:red} .b {color:blue}`, "p { color: red }\n.b { color: blue }"},
		{"never closed", `p {color:red} .b {color:blue; background:url(https://t.test/`, "p { color: red }\n.b { color: blue }"},
	} {
		t.Run(c.name, func(t *testing.T) { assert.Equal(t, c.want, Sheet(c.in, "", all)) })
	}
	assert.Equal(t, "@media screen { p { color: red } }", Sheet("p{color:red}", "screen", all), "the media its element names")
	assert.Empty(t, Sheet("p{color:red}", "print", all))
	assert.Empty(t, Sheet("p{color:red}", strings.Repeat("screen,", 200)+"screen", all), "far longer than any app writes")
}

func TestAVeryLargeStyleBlockStopsAtARule(t *testing.T) {
	big := Sheet(strings.Repeat(".a {color:red}\n", 200_000), "", 1000)
	assert.LessOrEqual(t, len(big), 1000)
	assert.True(t, strings.HasSuffix(big, "}"))
	lists := "@media screen" + strings.Repeat(",screen", 1<<17) + "{" + strings.Repeat("@media all{}", 1<<16) + "}" // a list so long that one more look at it for each block takes minutes
	for _, s := range []string{lists, "@media screen{" + strings.Repeat("@media (max-width:480px){p{}}", 1<<15) + "}", strings.Repeat("(", 1<<20), strings.Repeat("{", 1<<20), strings.Repeat("@media screen{", 1<<16), strings.Repeat("a,", 1<<19), strings.Repeat("/*", 1<<19), strings.Repeat("<!--[if", 1<<17), strings.Repeat("p{color:red;", 1<<16)} {
		began := time.Now()
		_ = Sheet(s, "", all)
		_ = Attribute(s)
		assert.Less(t, time.Since(began), 5*time.Second, s[:7])
	}
}
