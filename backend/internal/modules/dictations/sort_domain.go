package dictations

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// Numbers never reach the AI: each in the notes (a salary, a notice period, a
// year) is sent as a placeholder, ⟨1⟩, ⟨2⟩..., and put back in the answer.
// A currency or "k" next to it stays, so the AI still sees which is a salary.
// An amount said in words ("eight thousand two hundred", "lapan ribu",
// "八千五") is hidden too (redact.Number); small ones ("two months") stay,
// to read.

// placeholder finds ⟨n⟩ in an answer (or <n>, should the AI write it so).
var placeholder = regexp.MustCompile(`[⟨<](\d{1,3})[⟩>]`)

// Mask replaces every number in text with a placeholder, returning the numbers
// in order. With alike, a number said again has the placeholder it had before
// (1.291.1): a call set for "8:15" said it four times, and the AI, given four
// pairs of codes, could not tell that they were one time of day. A person's own
// notes have one for each, as each has to come back (Restore).
func Mask(text string, alike bool) (string, []string) {
	var amounts []string
	at := map[string]int{}
	masked := redact.Number.ReplaceAllStringFunc(text, func(n string) string {
		if !redact.SaysAmount(n) { // words, but no amount: "two months"
			return n
		}
		if !alike || at[n] == 0 {
			amounts = append(amounts, n)
			at[n] = len(amounts)
		}
		return fmt.Sprintf("⟨%d⟩", at[n])
	})
	return masked, amounts
}

// Unmask puts the numbers back into an answer's text, noting each placeholder used.
func Unmask(text string, amounts []string, used map[int]bool) (string, bool) {
	ok := true
	out := placeholder.ReplaceAllStringFunc(text, func(p string) string {
		n, _ := strconv.Atoi(placeholder.FindStringSubmatch(p)[1])
		if n < 1 || n > len(amounts) {
			ok = false // a placeholder the notes did not have
			return ""
		}
		used[n] = true
		return amounts[n-1]
	})
	return strings.TrimSpace(out), ok
}

// Section is one of the sections notes are sorted into.
type Section struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	Description string `json:"description,omitempty"` // what goes in it (its hint in Settings): a rough sort reads it
}

// Sorted is what the notes say about each section, and what answers none.
type Sorted struct {
	Sections []SortedText `json:"sections"`
	Other    string       `json:"other"`
	Rough    bool         `json:"rough,omitempty"` // sorted by meaning, without the AI: to check (1.195.0)
}

// SortedText is a section's part of the notes.
type SortedText struct {
	Key  string `json:"key"`
	Text string `json:"text"`
}

// lost is what a person is told when the AI's answer left out a number (or
// made one up): nothing is filled in, the notes stay as spoken.
const lost = "The AI did not keep every number in the notes: nothing was sorted, the notes stay as spoken."

// roughLost is lost for a rough sort, which no AI made (1.195.0).
const roughLost = "Not every number in the notes came back from sorting them roughly: nothing was sorted, the notes stay as spoken."

// Restore puts the numbers back into the AI's sorting, keeping only the
// sections asked for, in their order. None may be made up and, for a
// person's own notes (every), every number must come back at least once;
// otherwise an error says the notes stay as they are. A recorded call's
// short notes leave out the small talk's numbers: the call is kept whole.
func Restore(asked []Section, got []SortedText, other string, amounts []string, every bool) (Sorted, string) {
	used := map[int]bool{}
	byKey := map[string]string{}
	for _, g := range got {
		byKey[g.Key] = strings.TrimSpace(byKey[g.Key] + " " + g.Text)
	}
	out := Sorted{Sections: []SortedText{}}
	for _, s := range asked {
		text, ok := Unmask(byKey[s.Key], amounts, used)
		if !ok {
			return Sorted{}, lost
		}
		if text != "" {
			out.Sections = append(out.Sections, SortedText{Key: s.Key, Text: text})
		}
	}
	rest, ok := Unmask(other, amounts, used)
	if !ok || (every && len(used) != len(amounts)) {
		return Sorted{}, lost
	}
	out.Other = rest
	return out, ""
}

// SoFar is what the AI has written of a sort until now (1.291.0): one more
// part of it, its numbers put back, added to those before it. Parts may come
// in any order and only ever grow, so each section's longest text stands. A
// text with a number the notes did not have is left out: the page never shows
// a gap where a figure was, and the whole answer is checked by Restore.
func SoFar(asked []Section, was Sorted, got []SortedText, other string, amounts []string) Sorted {
	texts := map[string]string{}
	for _, t := range was.Sections {
		texts[t.Key] = t.Text
	}
	longer := func(before, part string) string {
		if text, ok := Unmask(part, amounts, map[int]bool{}); ok && len(text) > len(before) {
			return text
		}
		return before
	}
	for _, g := range got {
		texts[g.Key] = longer(texts[g.Key], g.Text)
	}
	out := Sorted{Sections: []SortedText{}, Other: longer(was.Other, other)}
	for _, s := range asked {
		if texts[s.Key] != "" {
			out.Sections = append(out.Sections, SortedText{Key: s.Key, Text: texts[s.Key]})
		}
	}
	return out
}
