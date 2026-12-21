package assistant

// The chat's earlier turns as the AI may see them now (Bola remembers,
// 1.241.0): each question as the AI saw it when asked, the candidates as the
// chat's labels now (renumbered when the labels started again past
// deskPeopleMax), no money and not the page's person; one still being
// answered says so, a failed one is left out.

import (
	"regexp"
	"strconv"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// stillAnswering stands for the answer of an earlier question still being answered.
const stillAnswering = "(still being answered separately: do not answer it here)"

// earlierTurns are the chat's earlier turns (rows newest first, as listed),
// as the AI may see them with the labels now.
func earlierTurns(rows []store.AssistantAnswer, d Desk, labels Labels, person redact.Identity) []Turn {
	out := make([]Turn, 0, len(rows))
	for _, r := range rows {
		q := r.Question
		if r.QuestionAi != nil {
			q = r.QuestionAi // as the AI saw it then: an old page's person never comes back
		}
		var t Turn
		if q != nil {
			re := relabel(*q, r.People, labels) // before the names: the labels it puts in are never mapped again
			t.Question = LabelNames(deref(CleanChat(&re, person)), d, labels)
		}
		switch {
		case r.Status == "queued":
			t.Answer = stillAnswering
		case r.Answer == nil:
			t.Question = "" // failed: left out
		default:
			answer := *r.Answer
			if notes := doneNotes(r.Actions); notes != "" { // "Saved 10 to …": that folder (1.250.0), names as labels
				answer += "\n" + LabelNames(notes, d, labels)
			}
			t.Answer = redact.WithoutMoney(redact.ScrubWith(relabel(answer, r.People, labels), person, "the person"))
		}
		out = append(out, t)
	}
	return out
}

// labelPhrase is "Candidates 1 and 3" or "the Candidate 2"; unitAfter is a
// unit after its number ("Candidate 2 weeks ago" is no label). RE2 has no
// lookahead: the unit is checked after each match.
var (
	labelPhrase = regexp.MustCompile(`(?i)\b(?:(the )?candidates (\d{1,3}(?:\s*(?:,|,? and|,? or|&)\s*\d{1,3})+)|(the |a )?candidate (\d{1,3}))\b`)
	unitAfter   = regexp.MustCompile(`(?i)^\s*(?:%|(?:years?|yrs?|months?|weeks?|days?|hours?|minutes?|times?|x)\b)`)
	labelNumber = regexp.MustCompile(`\d{1,3}`)
)

// labelMatches are the label phrases of a text ([start, end, ...submatches]),
// those followed by a unit left out.
func labelMatches(text string) [][]int {
	var out [][]int
	for _, m := range labelPhrase.FindAllStringSubmatchIndex(text, -1) {
		if !unitAfter.MatchString(text[m[1]:]) {
			out = append(out, m)
		}
	}
	return out
}

// relabel writes an earlier text's "Candidate n" (labels was) with the
// labels now: unchanged while they did not start again; else each through
// who it was to their label now, or "a candidate" when they have none. One
// pass, so 2 → 3 and 3 → 2 swap.
func relabel(text string, was, now Labels) string {
	if !Restarted(was, now) {
		return text
	}
	to := func(n string) (string, bool) {
		i, err := strconv.Atoi(n)
		if err != nil || i < 1 || i > len(was) {
			return "", false
		}
		if label := now.of(was[i-1]); label != "a candidate" {
			return strings.TrimPrefix(label, "Candidate "), true
		}
		return "", false
	}
	var b strings.Builder
	last := 0
	for _, m := range labelMatches(text) {
		b.WriteString(text[last:m[0]])
		last = m[1]
		if m[4] >= 0 { // several
			list, ok := text[m[4]:m[5]], true
			mapped := labelNumber.ReplaceAllStringFunc(list, func(n string) string {
				v, good := to(n)
				ok = ok && good
				return v
			})
			if !ok {
				b.WriteString("some candidates")
				continue
			}
			b.WriteString(text[m[0]:m[4]] + mapped)
			continue
		}
		if v, ok := to(text[m[8]:m[9]]); ok {
			b.WriteString(text[m[0]:m[8]] + v)
		} else {
			b.WriteString("a candidate")
		}
	}
	b.WriteString(text[last:])
	return b.String()
}
