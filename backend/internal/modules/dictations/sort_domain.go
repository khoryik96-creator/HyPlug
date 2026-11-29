package dictations

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Numbers never reach the AI: each in the notes (a salary, a notice period, a
// year) is sent as a placeholder, ⟨1⟩, ⟨2⟩..., and put back in the answer.
// A currency or "k" next to it stays, so the AI still sees which is a salary.
var number = regexp.MustCompile(`\d[\d,.]*\d|\d`)

// placeholder finds ⟨n⟩ in an answer (or <n>, should the AI write it so).
var placeholder = regexp.MustCompile(`[⟨<](\d{1,3})[⟩>]`)

// Mask replaces every number in text with a placeholder, returning the numbers in order.
func Mask(text string) (string, []string) {
	var amounts []string
	masked := number.ReplaceAllStringFunc(text, func(n string) string {
		amounts = append(amounts, n)
		return fmt.Sprintf("⟨%d⟩", len(amounts))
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
	Key   string `json:"key"`
	Label string `json:"label"`
}

// Sorted is what the notes say about each section, and what answers none.
type Sorted struct {
	Sections []SortedText `json:"sections"`
	Other    string       `json:"other"`
}

// SortedText is a section's part of the notes.
type SortedText struct {
	Key  string `json:"key"`
	Text string `json:"text"`
}

// lost is what a person is told when the AI's answer left out a number (or
// made one up): nothing is filled in, the notes stay as spoken.
const lost = "The AI did not keep every number in the notes: nothing was sorted, the notes stay as spoken."

// Restore puts the numbers back into the AI's sorting, keeping only the
// sections asked for, in their order. Every number must come back (at least
// once) and none be made up; otherwise an error says the notes stay as they are.
func Restore(asked []Section, got []SortedText, other string, amounts []string) (Sorted, string) {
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
	if !ok || len(used) != len(amounts) {
		return Sorted{}, lost
	}
	out.Other = rest
	return out, ""
}
