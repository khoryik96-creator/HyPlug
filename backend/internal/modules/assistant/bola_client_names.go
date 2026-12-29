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

// wordRun is words of a question that stand together: said[from:to], from
// the at-th of the left-over words on.
type wordRun struct{ from, to, at int }

const (
	clientNameWords = 5 // words of a name looked up
	clientNameRuns  = 3 // names looked up
)

// runs are the left-over words that stand together, as a name would.
func (a ClientAsk) runs() []wordRun {
	var out []wordRun
	for i, at := range a.restAt {
		if n := len(out); n > 0 && out[n-1].to == at {
			out[n-1].to++
			continue
		}
		out = append(out, wordRun{from: at, to: at + 1, at: i})
	}
	out = slices.DeleteFunc(out, func(r wordRun) bool { return r.to-r.from > clientNameWords })
	return out[:min(len(out), clientNameRuns)]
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
// called but for a letter or two: the closest only.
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
	for _, client := range near {
		name, least := "", allowed+1
		for _, w := range strings.Fields(client.Core) {
			name += w
			least = min(least, findquery.Slips(c, name))
		}
		switch {
		case least > allowed || allowed == 0:
		case least < allowed || len(out) == 0:
			allowed, out = max(least, 1), []NamedClient{client}
		default:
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

// follows reports a question that goes on from the one before: "and the
// benefits?", "what about Bluewater?".
func follows(said []string) bool {
	return isOneOf(said[0], "and", "also", "plus", "then", "dan") || len(said) > 1 && isOneOf(said[0], "what", "how") && said[1] == "about"
}
