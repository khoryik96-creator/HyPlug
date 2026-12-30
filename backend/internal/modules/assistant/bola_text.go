package assistant

// What people wrote or typed as the AI may read it (1.215.0; in one place and
// with the names of clients left whole since 1.301.0): no phone, email or
// link, and everyone's name as their label ("Candidate 3"). A client's name
// is no secret and often holds a person's ("Tan Contoh Motor", "Goh & Lim"):
// where a text names one that is known here, it stays as written, or the
// answer would call them "Mei Tan Contoh Motor". So does a day written
// "2026-12-01", which looks like a phone number. Pure functions.

import (
	"cmp"
	"maps"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// catchUpText cleans what people wrote: the names of those added come out,
// the names of the companies kept stay.
type catchUpText struct {
	people    []labelled
	has       map[string]nameUse    // who has a name word (folded)
	companies map[string][][]string // the names kept, as words, by their first
}

type labelled struct {
	id    redact.Identity
	label string
	// The words of id.Full and of id.Names, folded: only those a text has
	// are looked for in it.
	full, names []string
}

// nameUse is how many of them have a name word ("Tan").
type nameUse struct{ candidates, contacts int }

func (u nameUse) shared() bool { return u.candidates+u.contacts > 1 }

// anyone stands for a name word that more than one of them has.
func (u nameUse) anyone() string {
	switch {
	case u.contacts == 0:
		return "a candidate"
	case u.candidates == 0:
		return "a contact"
	}
	return "someone"
}

// add has a person's name written as label.
func (c *catchUpText) add(id redact.Identity, label string) {
	p := labelled{id: id, label: label}
	for _, w := range id.Full {
		p.full = append(p.full, folded(w))
	}
	for _, w := range id.Names {
		p.names = append(p.names, folded(w))
	}
	if c.has == nil {
		c.has = map[string]nameUse{}
	}
	for _, w := range slices.Compact(slices.Sorted(slices.Values(p.names))) { // "ALI bin Ali" has it once
		u := c.has[w]
		if strings.Contains(strings.ToLower(label), ScreenContact) {
			u.contacts++
		} else {
			u.candidates++
		}
		c.has[w] = u
	}
	c.people = append(c.people, p)
}

// addAs has a person's name written as label where a text has it in one of
// these other ways: the whole of it, and those of its words that the name
// saved has not ("Nguyen" for Nguyễn).
func (c *catchUpText) addAs(names []string, saved, label string) {
	known := redact.IdentityOf(saved, "", "").Names
	for _, name := range names {
		id := redact.IdentityOf(name, "", "")
		id.Names = slices.DeleteFunc(id.Names, func(w string) bool {
			return slices.ContainsFunc(known, func(k string) bool { return strings.EqualFold(k, w) })
		})
		known = append(known, id.Names...)
		c.add(id, label)
	}
}

// joins are words that may stand for the "&" of a name, or be left out.
var joins = wordSet(`and dan`)

// keep has a company's name stay as written wherever a text has it, with or
// without its legal form.
func (c *catchUpText) keep(name string) {
	if c.companies == nil {
		c.companies = map[string][][]string{}
	}
	for _, form := range [][]string{findquery.Words(name), coreName(name)} {
		form = slices.DeleteFunc(slices.Clone(form), func(w string) bool { return joins[w] })
		if len(form) < 2 { // one word alone is a person's first, if one has it
			continue
		}
		if !slices.ContainsFunc(c.companies[form[0]], func(f []string) bool { return slices.Equal(f, form) }) {
			c.companies[form[0]] = append(c.companies[form[0]], form)
		}
	}
}

// folded is s with its letters in one case, as a pattern that ignores case
// compares them.
func folded(s string) string {
	return strings.Map(func(r rune) rune {
		least := r
		for f := unicode.SimpleFold(r); f != r; f = unicode.SimpleFold(f) {
			least = min(least, f)
		}
		return unicode.ToLower(least)
	}, s)
}

// mentioned are those a text may name, each with the words of their name
// that it has: of the hundreds of people a long chat knows, only these few
// are looked for in it.
func (c catchUpText) mentioned(text string) []labelled {
	var out []labelled
	in := folded(text)
	for _, p := range c.people {
		m := labelled{label: p.label}
		if !slices.ContainsFunc(p.full, func(w string) bool { return !strings.Contains(in, w) }) {
			m.id.Full = p.id.Full
		}
		for i, w := range p.names {
			if strings.Contains(in, w) {
				m.id.Names, m.names = append(m.id.Names, p.id.Names[i]), append(m.names, w)
			}
		}
		if len(m.id.Full) > 0 || len(m.names) > 0 {
			out = append(out, m)
		}
	}
	return out
}

// put writes the labels in place of the names, around the names kept. typed
// is what someone typed in the chat ("where is dana at?"): a name counts in
// small letters too.
func (c catchUpText) put(text string, typed bool) string {
	here := c.mentioned(text)
	if len(here) == 0 {
		return text
	}
	var b strings.Builder
	from := 0
	for _, k := range c.kept(text, here, typed) {
		b.WriteString(c.labels(text[from:k[0]], here, typed) + text[k[0]:k[1]])
		from = k[1]
	}
	return b.String() + c.labels(text[from:], here, typed)
}

// labels replaces each whole name first, then the words of a name only one
// of them has, then the words more of them share, so "Siti Tan and Wei Tan"
// is never "Candidate 1 Candidate 2".
func (c catchUpText) labels(text string, here []labelled, typed bool) string {
	text = wholeNames(text, here, typed)
	shared := map[string][]string{}
	for _, p := range here {
		var own []string
		for i, w := range p.id.Names {
			u := c.has[p.names[i]]
			if !u.shared() {
				own = append(own, w)
			} else if as := u.anyone(); !slices.Contains(shared[as], w) {
				shared[as] = append(shared[as], w)
			}
		}
		text = once(redact.Identity{Full: p.id.Full, Names: own}.ReplaceNames(text, p.label, typed), p.label)
	}
	for _, as := range slices.Sorted(maps.Keys(shared)) {
		text = once(redact.Identity{Names: shared[as]}.ReplaceNames(text, as, typed), as)
	}
	return text
}

// once writes a label that follows itself one time: "Lim Dana", surname
// first, is one Candidate 1.
func once(text, label string) string {
	if !strings.Contains(text, label+" "+label) {
		return text
	}
	l := regexp.QuoteMeta(label)
	return regexp.MustCompile(l+`(?: +`+l+`\b)+`).ReplaceAllLiteralString(text, label)
}

func wholeNames(text string, here []labelled, typed bool) string {
	for _, p := range here {
		text = redact.Identity{Full: p.id.Full}.ReplaceNames(text, p.label, typed)
	}
	return text
}

// nameBreak is a sign between two words that no name goes on after: "I met
// Tan. Contoh was shut" names no Tan Contoh Motor.
var nameBreak = regexp.MustCompile(`[,;:!?\n]|\.\s`)

// kept is where a text has a kept company's name: all of it, or two words
// or more from its beginning ("tan contoh" of Tan Contoh Motor). Not where
// the words are all in one person's name, nor where someone's whole name
// stands there but for within the company's own ("Dana Lim Consulting").
func (c catchUpText) kept(text string, here []labelled, typed bool) [][2]int {
	if len(c.companies) == 0 {
		return nil
	}
	at := typedWord.FindAllStringIndex(text, -1)
	said := make([]string, len(at))
	for i, w := range at {
		said[i] = strings.Join(findquery.Words(text[w[0]:w[1]]), "")
	}
	upTo := func(i int, form []string) int { // the last word of form's that stands from i on
		last, k := i, 1
		for j := i + 1; j < len(said) && k < len(form) && !nameBreak.MatchString(text[at[j-1][1]:at[j][0]]); j++ {
			if said[j] == form[k] || said[j] == form[k]+"s" { // "tan contoh motors rate"
				last, k = j, k+1
			} else if !joins[said[j]] {
				break
			}
		}
		return last
	}
	var out, whole [][2]int
	for i := 0; i < len(said); i++ {
		last := i
		for _, form := range c.companies[said[i]] {
			last = max(last, upTo(i, form))
		}
		if last == i {
			continue
		}
		if whole == nil {
			whole = [][2]int{}
			for _, p := range here {
				whole = append(whole, p.id.WholeName(text, typed)...)
			}
		}
		span := [2]int{at[i][0], at[last][1]}
		if isTheirs(span, said[i:last+1], whole, here) {
			continue
		}
		out = append(out, span)
		i = last
	}
	return out
}

// isTheirs reports words that name a person rather than a company.
func isTheirs(span [2]int, said []string, whole [][2]int, here []labelled) bool {
	for _, w := range whole {
		within := span[0] <= w[0] && w[1] <= span[1] && span != w
		if w[0] < span[1] && span[0] < w[1] && !within {
			return true
		}
	}
	return slices.ContainsFunc(here, func(p labelled) bool {
		name := findquery.Words(strings.Join(p.id.Names, " "))
		return !slices.ContainsFunc(said, func(w string) bool { return !slices.Contains(name, w) && !joins[w] })
	})
}

// clean is what people wrote for Catch me up: no salary or other amounts,
// and every number hidden, too (a label may hold one: they go in last).
func (c catchUpText) clean(text string, n int) string {
	return clip(c.put(redact.WithoutNumbers(redact.WithoutMoney(redact.Scrub(strings.TrimSpace(text), redact.Identity{}))), false), n)
}

// row is a Today row as the AI reads it: no contact details or amounts and
// the candidates as their labels, but its counts, days and times kept ("at
// Submitted for 9 days", "Today, 3:00 PM"): HyPlug wrote them, not a person.
func (c catchUpText) row(text string, n int) string {
	return clip(c.put(keepDays(strings.TrimSpace(text), func(s string) string {
		return redact.WithoutAmounts(redact.WithoutMoney(redact.Scrub(s, redact.Identity{})))
	}), false), n)
}

// withAmounts is row with its amounts kept: what Bola looks up may hold a
// salary or a fee, for someone whose role shows it (1.301.0).
func (c catchUpText) withAmounts(text string, n int) string {
	return clip(c.put(withoutContacts(strings.TrimSpace(text)), false), n)
}

// names is what the recruiter typed with only the names out of it (a
// question keeps its numbers: "the top 3"), typed in small letters too.
func (c catchUpText) names(text string) string { return c.put(withoutContacts(text), true) }

// firm is where a candidate works or worked: as written, but for the whole
// name of someone in it ("Dana Lim Consulting"). kept says it has none.
func (c catchUpText) firm(name string) (shown string, kept bool) {
	name = withoutContacts(strings.Join(strings.Fields(name), " "))
	shown = wholeNames(name, c.mentioned(name), false)
	return shown, shown == name
}

func withoutContacts(text string) string {
	return keepDays(text, func(s string) string { return redact.Scrub(s, redact.Identity{}) })
}

// writtenDate is a day as people write it with dashes or dots: 2026-12-31,
// 31.12.2026.
var writtenDate = regexp.MustCompile(`(?:19|20)\d{2}[-.](?:0?[1-9]|1[0-2])[-.](?:[12]\d|3[01]|0?[1-9])|(?:[12]\d|3[01]|0?[1-9])[-.](?:0?[1-9]|1[0-2])[-.](?:19|20)\d{2}`)

// keepDays cleans the text between the days written in it, which are left as
// they are: "2026-12-31" would be taken out as a phone number. One that is
// part of a longer number, an email or a link is no day.
func keepDays(text string, clean func(string) string) string {
	var b strings.Builder
	from := 0
	for _, m := range writtenDate.FindAllStringIndex(text, -1) {
		if partOfMore(text, m) {
			continue
		}
		b.WriteString(clean(text[from:m[0]]) + text[m[0]:m[1]])
		from = m[1]
	}
	return b.String() + clean(text[from:])
}

func partOfMore(text string, m []int) bool {
	number := func(at int) bool {
		return at >= 0 && at < len(text) && strings.IndexByte("0123456789+-", text[at]) >= 0
	}
	if number(m[0]-1) || number(m[1]) {
		return true
	}
	from, to := strings.LastIndexFunc(text[:m[0]], unicode.IsSpace)+1, len(text)
	if n := strings.IndexFunc(text[m[1]:], unicode.IsSpace); n >= 0 {
		to = m[1] + n
	}
	word := text[from:to]
	return strings.Contains(word, "@") || strings.Contains(word, "/") && strings.ContainsFunc(word, unicode.IsLetter)
}

// LabelNames takes the desk's candidates out of what the recruiter typed: each
// name as its label ("Draft a WhatsApp to Dana" → "… to Candidate 2").
func LabelNames(s string, d Desk, labels Labels) string {
	return deskText(d, labels).names(s)
}

// deskText cleans the desk's words as Catch me up does: names as labels, no
// contact details, amounts or numbers. A candidate read but not written out
// (past a job's first few, or past the labels' limit) has no label: still
// never named, as "a candidate". The clients it shows keep their names.
func deskText(d Desk, labels Labels) catchUpText {
	var t catchUpText
	known := make(map[string]bool, len(labels))
	for i, id := range labels {
		known[id] = true
		if name := strings.TrimSpace(d.Names[id]); name != "" {
			t.add(redact.IdentityOf(name, "", ""), labels.at(i))
		}
	}
	for _, id := range slices.Sorted(maps.Keys(d.Names)) {
		if name := strings.TrimSpace(d.Names[id]); name != "" && !known[id] {
			t.add(redact.IdentityOf(name, "", ""), unlabelled(id))
		}
	}
	for _, id := range slices.Sorted(maps.Keys(d.Hidden)) {
		t.add(redact.IdentityOf(d.Hidden[id], "", ""), labels.of(id))
	}
	for _, id := range slices.Sorted(maps.Keys(d.As)) { // last: whoever has the name just so is meant by it
		t.addAs(d.As[id], cmp.Or(d.Names[id], d.Hidden[id]), labels.of(id))
	}
	for _, name := range d.companies() {
		t.keep(name)
	}
	return t
}

// companies are the clients the question names and those the desk shows.
func (d Desk) companies() []string {
	out := slices.Clone(d.Clients)
	for _, j := range d.Jobs {
		out = append(out, j.Company)
	}
	if d.Found != nil {
		out = append(out, d.Found.Company)
	}
	if d.Read != nil && d.Read.Job != nil {
		out = append(out, d.Read.Job.CompanyName)
	}
	if d.Screen != nil {
		out = append(out, d.Screen.Company)
		if d.Screen.Job != nil {
			out = append(out, d.Screen.Job.CompanyName)
		}
	}
	return out
}
