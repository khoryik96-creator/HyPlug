package assistant

// Names of clients that a question does not have as HyPlug does (1.299.0):
// misspelt ("Nothwind"), or only the part that tells two apart ("air", after
// "Northwind Air or Northwind Trading?"). Pure.

import (
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
)

// wordRun is words of a question that stand together: said[from:to].
type wordRun struct{ from, to int }

const clientNameWords = 5 // words of a name looked up

// runs are the left-over words that stand together, as a name would.
func (a ClientAsk) runs() []wordRun {
	var out []wordRun
	for _, at := range a.restAt {
		if n := len(out); n > 0 && out[n-1].to == at {
			out[n-1].to++
			continue
		}
		out = append(out, wordRun{at, at + 1})
	}
	return slices.DeleteFunc(out, func(r wordRun) bool { return r.to-r.from > clientNameWords })
}

// nameLeft is the one run of left-over words that stands where a client's
// name does ("the rate we signed with Nothwind", "nothwind rate"); false when
// more is left over, or it stands elsewhere ("is our fee normal?").
func (f *clientFacts) nameLeft() (wordRun, bool) {
	runs := f.ask.runs()
	if len(runs) != 1 || runs[0].to-runs[0].from != len(f.ask.Rest) {
		return wordRun{}, false
	}
	at := runs[0].from
	if short := len(f.ask.Rest) == 1 && utf8.RuneCountInString(f.said[at]) < 3; short && !shortClient(f.said, at) || !short && !slices.ContainsFunc(f.ask.Rest, func(w string) bool { return !isAmount(w) }) {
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

// inOrder are the words that pick from a choice by its order.
var inOrder = map[string]int{"first": 0, "1st": 0, "1": 0, "pertama": 0, "second": 1, "2nd": 1, "2": 1, "kedua": 1, "third": 2, "3rd": 2, "3": 2, "fourth": 3, "4th": 3, "4": 3, "fifth": 4, "5th": 4, "5": 4}

// pickedFrom are the clients of a choice whose name has all these words, or
// the one they name by its place ("the second one").
func pickedFrom(rest []string, choice []NamedClient) []NamedClient {
	if len(rest) == 0 {
		return nil
	}
	if i, ok := inOrder[rest[0]]; ok && len(rest) == 1 && i < len(choice) {
		return choice[i : i+1]
	}
	return slices.DeleteFunc(slices.Clone(choice), func(c NamedClient) bool {
		core := strings.Fields(c.Core)
		return slices.ContainsFunc(rest, func(w string) bool { return !slices.Contains(core, w) })
	})
}

// onlyNames reports a message that says no more than whose: "and Bluewater?".
func onlyNames(said []string, taken []bool) bool {
	for i, w := range said {
		if !taken[i] && !goesOn[w] && !slices.Contains(legalWords, w) {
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
