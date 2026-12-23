package htmlstyles

import (
	"strings"
	"testing"
	"time"

	"github.com/microcosm-cc/bluemonday"
)

func TestAllow(t *testing.T) {
	p := bluemonday.NewPolicy()
	p.AllowElements("p", "td")
	Allow(p, []string{"border", "border-top"}, "td")
	Allow(p, []string{"text-decoration"})
	for _, kept := range []string{
		`<td style="border: 1px solid rgba(1, 2, 3, 0.5)">Dana</td>`,
		`<td style="border-top: 2px dashed #7352D8">Dana</td>`,
		`<td style="border: initial">Dana</td>`,
		`<p style="text-decoration: underline dotted red">Dana</p>`,
	} {
		if got := p.Sanitize(kept); got != kept {
			t.Errorf("%s became %s", kept, got)
		}
	}
	if got := p.Sanitize(`<p style="border: 1px solid red">Dana</p>`); got != "<p>Dana</p>" {
		t.Errorf("a style of table cells stayed on a paragraph: %s", got)
	}
}

// A value the library would take hours over is refused at once.
func TestAllowRefusesEndlessValues(t *testing.T) {
	p := bluemonday.NewPolicy()
	p.AllowElements("td")
	Allow(p, []string{"border", "border-top", "text-decoration"}, "td")
	done := make(chan string, 1)
	var asked, want strings.Builder
	for _, name := range []string{"border", "border-top", "text-decoration"} {
		for _, word := range []string{"initial", "Inherit", "none", "0", "1px", "red", "underline"} {
			asked.WriteString(`<td style="` + name + ": " + strings.Repeat(word+" ", 40) + `x">Dana</td>`)
			want.WriteString("<td>Dana</td>")
		}
	}
	go func() { done <- p.Sanitize(asked.String()) }()
	select {
	case got := <-done:
		if got != want.String() {
			t.Errorf("kept: %s", got)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("still busy after 5 seconds")
	}
}

// The room above and below a paragraph stays; what could draw one over another, or push it off the page, does not.
func TestAllowParagraphSpace(t *testing.T) {
	p := bluemonday.NewPolicy()
	p.AllowElements("p", "li", "span")
	AllowParagraphSpace(p)
	for _, value := range []string{"0", "0px", "12pt", "13.33px", "1em"} {
		kept := `<p style="margin-top: ` + value + `; margin-bottom: ` + value + `">Dana</p>`
		if got := p.Sanitize(kept); got != kept {
			t.Errorf("%s became %s", kept, got)
		}
	}
	for _, value := range []string{"-12pt", "900px", "auto", "calc(1px - 9em)", "12", "10%", "50vh"} {
		if got := p.Sanitize(`<li style="margin-top: ` + value + `">Dana</li>`); got != "<li>Dana</li>" {
			t.Errorf("%s stayed: %s", value, got)
		}
	}
	// All four sides in one, as a browser writes a Word paragraph's once one side changed.
	for _, value := range []string{"0in 0in 0px", "0in 0in 12pt", "0cm", "0cm 0cm .0001pt 0.5in"} {
		kept := `<p style="margin: ` + value + `">Dana</p>`
		if got := p.Sanitize(kept); got != kept {
			t.Errorf("%s became %s", kept, got)
		}
	}
	for _, value := range []string{"-9px", "0 0 0 -40px", "0 auto", "0 0 900px", "0 0 0 0 0", "calc(1px - 9em) 0"} {
		if got := p.Sanitize(`<p style="margin: ` + value + `">Dana</p>`); got != "<p>Dana</p>" {
			t.Errorf("%s stayed: %s", value, got)
		}
	}
	if got := p.Sanitize(`<span style="margin-top: 12pt">Dana</span>`); got != "<span>Dana</span>" {
		t.Errorf("words got room of their own: %s", got)
	}
}
