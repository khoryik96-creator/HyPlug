package assistant

// Names of clients that a question does not have as HyPlug does (1.299.0):
// misspelt ("Nothwind"), or only the part that tells two apart ("air", after
// "Northwind Air or Northwind Trading?"); and what a name has beside the words
// it is compared by ("Contoh Sdn Bhd" is not "Contoh Pte Ltd"). Pure.

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
)

// wordRun is words of a question that stand together: said[from:to].
type wordRun struct{ from, to int }

const clientNameWords = 5 // words of a name looked up

// askedBeside are other things of a client asked for in the same breath:
// "nothwind jobs and benefits" is about "nothwind".
var askedBeside = wordSet(`job jobs role roles position positions vacancy vacancies opening openings contact contacts people note notes activity activities history
	address website meeting meetings candidate candidates submission submissions interviews invoices`)

// runs are the left-over words of a question that stand together, as a name
// would, without those that ask for something else beside it ("jobs and").
func (a ClientAsk) runs(said []string) []wordRun {
	var out []wordRun
	for _, at := range a.restAt {
		if compared(said[at]) && at+1 < len(said) && len(clientPhrases[said[at+1]]) > 0 { // "nothwind's highest rate"
			continue
		}
		if askedBeside[said[at]] && (at > 0 && isOneOf(said[at-1], "and", "or", "plus", "dan") || at+1 < len(said) && (isOneOf(said[at+1], "and", "or", "plus", "dan") || len(clientPhrases[said[at+1]]) > 0)) {
			continue
		}
		if n := len(out); n > 0 && out[n-1].to == at {
			out[n-1].to++
			continue
		}
		out = append(out, wordRun{at, at + 1})
	}
	return slices.DeleteFunc(out, func(r wordRun) bool {
		name := said[r.from:r.to]
		more := slices.ContainsFunc(name, func(w string) bool { return !compared(w) && !isAmount(w) })
		return len(name) > clientNameWords || !more && slices.ContainsFunc(name, compared) // "our average", "the top 5": no client is called so
	})
}

// nameLeft is the one run of left-over words that stands where a client's
// name does ("the rate we signed with Nothwind", "nothwind rate"); false when
// more is left over, or it stands elsewhere ("is our fee normal?").
func (f *clientFacts) nameLeft() (wordRun, bool) {
	runs := f.ask.runs(f.said)
	if len(runs) != 1 {
		return wordRun{}, false
	}
	at, name := runs[0].from, f.said[runs[0].from:runs[0].to]
	if short := len(name) == 1 && utf8.RuneCountInString(name[0]) < 3; short && !shortClient(f.said, at) || !short && !slices.ContainsFunc(name, func(w string) bool { return !isAmount(w) }) {
		return wordRun{}, false
	}
	before := at - 1
	for before >= 0 && isOneOf(f.said[before], "the", "a", "client", "company", "syarikat") {
		before--
	}
	return runs[0], before < 0 || isOneOf(f.said[before], "with", "at", "for", "from", "of", "by", "to", "in", "about", "and", "does", "do", "did", "has", "have", "is", "s", "charge", "dengan", "untuk", "bagi", "dari", "di", "kat")
}

// shortClient reports that said[at], of one or two letters, may be a client's
// name or the beginning of it ("the rate with HP", "3M's fee"): no word that
// is short itself, nor an amount ("for 8k", "2 placements").
func shortClient(said []string, at int) bool {
	w := said[at]
	if notAName[w] || clientFiller[w] || !strings.ContainsFunc(w, unicode.IsLetter) {
		return false
	}
	return !isAmount(w) || at > 0 && isOneOf(said[at-1], "with", "dengan") || at+1 < len(said) && said[at+1] == "s"
}

// typedWord is a word of a question as it was typed.
var typedWord = regexp.MustCompile(`[\p{L}\p{M}\p{N}]+`)

// lessTheirS is a question without the "s" at the end of its words, to look
// up the clients typed with one and no apostrophe: "northwinds benefits".
func lessTheirS(question string) string {
	return typedWord.ReplaceAllStringFunc(question, func(w string) string {
		if len(w) > 3 && (w[len(w)-1] == 's' || w[len(w)-1] == 'S') {
			return w[:len(w)-1]
		}
		return w
	})
}

// manyOfThem are words that show the word before to be more than one of
// something, no client's name with an "s": "northwinds are strong today".
var manyOfThem = wordSet(`are were is was have has had do does did will would can could should may might that which who of`)

// withTheirS puts the apostrophe where a client's name was typed with an "s"
// but without one ("northwinds jobs and benefits"), for the question to be
// read as with it. names are the clients', without their legal form. Never
// where a client is called so as typed ("Suria Foods"); and beside a client
// named otherwise, only before what is asked for ("Bluewater and northwinds rate").
func withTheirS(question string, names []string) string {
	at := typedWord.FindAllStringIndex(question, -1)
	said := make([]string, len(at))
	for i, w := range at {
		said[i] = strings.Join(findquery.Words(question[w[0]:w[1]]), "")
	}
	cores := make([][]string, len(names))
	for i, n := range names {
		cores[i] = findquery.Words(n)
	}
	named := func(i int, last string) bool { // a name, or its beginning, ends with last at i
		return slices.ContainsFunc(cores, func(core []string) bool {
			for k := 0; k < len(core) && k <= i; k++ {
				if core[k] == last && slices.Equal(core[:k], said[i-k:i]) && tellsAClient(core[:k+1], k+1 == len(core)) {
					return true
				}
			}
			return false
		})
	}
	known := false // a client is named as typed
	for i, w := range said {
		known = known || named(i, w)
	}
	for i := len(said) - 1; i >= 0; i-- { // the last first: the places before it stay as they are
		name, ok := strings.CutSuffix(said[i], "s")
		if !ok || utf8.RuneCountInString(name) < 3 || knownWords[said[i]] || named(i, said[i]) || !named(i, name) {
			continue
		}
		next := ""
		if i+1 < len(said) {
			next = said[i+1]
		}
		if manyOfThem[next] || known && len(clientPhrases[next]) == 0 && !askedBeside[next] {
			continue
		}
		end := at[i][1] - 1 // its "s"
		question = question[:end] + "'" + question[end:]
	}
	return question
}

// asTyped are words of the question as they were typed: "Nothwind".
func asTyped(question string, said []string, run wordRun) string {
	typed := strings.FieldsFunc(question, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsMark(r) && !unicode.IsNumber(r) })
	if len(typed) != len(said) { // a sign that stands for letters
		typed = said
	}
	return strings.Join(typed[run.from:run.to], " ")
}

// spelt are the clients of near whose name, or the words it begins with, is
// called but for a letter or two, or that have called in their name: the
// closest only.
func spelt(called string, near []NamedClient) []NamedClient {
	c := strings.ReplaceAll(called, " ", "")
	allowed := 0
	switch n := utf8.RuneCountInString(c); {
	case n >= 12:
		allowed = 3
	case n >= 7:
		allowed = 2
	case n >= 4:
		allowed = 1
	}
	var out []NamedClient
	closest := 0
	part := " " + called + " "
	for _, client := range near {
		name, least := "", allowed+1
		for _, w := range strings.Fields(client.Core) {
			name += w
			least = min(least, findquery.Slips(c, name))
		}
		if strings.Contains(" "+client.Core+" ", part) && tellsAClient(strings.Fields(called), false) { // "Bintang" of Agensi Pekerjaan Bintang
			least = 0
		}
		switch {
		case least > allowed || allowed == 0:
		case len(out) == 0 || least < closest:
			closest, out = least, []NamedClient{client}
		case least == closest:
			out = append(out, client)
		}
	}
	return out
}

// written are the words of a client's name as HyPlug has it.
func (c NamedClient) written() []string { return findquery.Words(c.Name) }

// asWritten takes the words around a name that are the name's too, as it is
// written ("Contoh Pte Ltd", "Suria (Singapore)", "PT Contoh"), and keeps the
// clients that have most of them: of these, those said in full.
func (s clientSpan) asWritten(said []string, taken []bool) clientSpan {
	out := s
	for _, c := range s.of {
		core := strings.Fields(c.Core)
		beside := slices.DeleteFunc(c.written(), func(w string) bool { return slices.Contains(core, w) || len(clientPhrases[w]) > 0 })
		from, to := s.from, s.to
		for i := to; i < len(said) && !taken[i] && slices.Contains(beside, said[i]); i++ {
			if !clientFiller[said[i]] || said[i] == "m" { // "Contoh's": no "Contoh (S)"
				to = i + 1
			}
		}
		if from > 0 && !taken[from-1] && said[from-1] == "pt" && slices.Contains(beside, "pt") {
			from--
		}
		switch more := (to - from) - (out.to - out.from); {
		case more > 0:
			out = clientSpan{from, to, []NamedClient{c}}
		case more == 0 && to-from > s.to-s.from:
			out.of = append(out.of, c)
		}
	}
	if full := slices.DeleteFunc(slices.Clone(out.of), func(c NamedClient) bool { return !out.inFull(c) }); len(full) > 0 && out.to-out.from > s.to-s.from {
		out.of = full
	}
	return out
}

// inFull reports a client whose name, as it is written, is all in a span.
func (s clientSpan) inFull(c NamedClient) bool { return len(c.written()) == s.to-s.from }

// eachNameOnce leaves out a client written the same as one before it: asking
// which one is meant would name it twice.
func eachNameOnce(of []NamedClient) []NamedClient {
	var out []NamedClient
	for _, c := range of {
		if !slices.ContainsFunc(out, func(o NamedClient) bool { return slices.Equal(o.written(), c.written()) }) {
			out = append(out, c)
		}
	}
	return out
}

// offeredIn are the clients of found that an answer asks to pick from
// ("Which client do you mean: Northwind Air or Northwind Trading?"), in its order.
func offeredIn(answer string, found []NamedClient) []NamedClient {
	list, ok := strings.CutPrefix(strings.TrimSuffix(answer, "?"), whichClient+": ")
	if !ok {
		return nil
	}
	commas := func(s string) string { return ", " + strings.ReplaceAll(s, " or ", ", ") + ", " } // a name may have an "or" or a comma of its own
	list = commas(list)
	at := func(c NamedClient) int { return strings.Index(list, commas(c.Name)) }
	out := slices.DeleteFunc(slices.Clone(found), func(c NamedClient) bool { return at(c) < 0 })
	slices.SortStableFunc(out, func(a, b NamedClient) int { return at(a) - at(b) })
	return eachNameOnce(out)
}

// inOrder are the words that pick from a choice by its order.
var inOrder = map[string]int{"first": 0, "1st": 0, "1": 0, "pertama": 0, "second": 1, "2nd": 1, "2": 1, "kedua": 1, "third": 2, "3rd": 2, "3": 2, "fourth": 3, "4th": 3, "4": 3, "fifth": 4, "5th": 4, "5": 4}

// pickedFrom are the clients of a choice whose name has all these words but
// those that say nothing ("the marine one", "sdn bhd"), the one of just these
// words first; or the one they name by its place ("the second one").
func pickedFrom(said []string, choice []NamedClient) []NamedClient {
	inAName := func(w string) bool {
		return slices.ContainsFunc(choice, func(c NamedClient) bool { return slices.Contains(c.written(), w) })
	}
	says := slices.DeleteFunc(slices.Clone(said), func(w string) bool {
		return (goesOn[w] || clientFiller[w]) && (len(w) > 1 || !inAName(w)) // "the M one", of "Contoh (M)" and "Contoh (S)"
	})
	if len(says) == 0 {
		return nil
	}
	if i, ok := inOrder[says[0]]; ok && len(says) == 1 && i < len(choice) && !inAName(says[0]) {
		return choice[i : i+1]
	}
	out := slices.DeleteFunc(slices.Clone(choice), func(c NamedClient) bool {
		return slices.ContainsFunc(says, func(w string) bool { return !slices.Contains(c.written(), w) })
	})
	if i := slices.IndexFunc(out, func(c NamedClient) bool { return len(c.written()) == len(says) }); i >= 0 {
		return out[i : i+1]
	}
	return out
}

// onlyNames reports a message that says no more than whose: "and Bluewater?",
// "and Bluewater's?".
func onlyNames(said []string, taken []bool) bool {
	for i, w := range said {
		if !taken[i] && !goesOn[w] && !legalForms[w] && (w != "s" || i == 0 || !taken[i-1]) {
			return false
		}
	}
	return true
}

// follows reports a question that goes on from the one before: "and the
// benefits?", "what about Bluewater?".
func follows(said []string) bool {
	return isOneOf(said[0], "and", "also", "plus", "then", "dan") || len(said) > 1 && isOneOf(said[0], "what", "how") && said[1] == "about"
}
