package assistant

// The chat's earlier turns as the AI may see them now (Bola remembers,
// 1.241.0): each question as the AI saw it when asked, the candidates as the
// chat's labels now (renumbered when the labels started again past
// deskPeopleMax), never the page's person, and of those whose amounts the
// recruiter's role no longer shows none at all (needs); one still being
// answered says so, a failed one is left out.

import (
	"regexp"
	"slices"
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
			t.Answer = redact.ScrubWith(relabel(answer, r.People, labels), person, "the person") // its amounts are the recruiter's to see: else it is not listed (needs)
		}
		out = append(out, t)
	}
	return out
}

// labelPhrase is "Candidates 1 and 3" or "the Contact 2"; unitAfter is a
// unit after its number ("Candidate 2 weeks ago" is no label), whomAfter who
// is to be contacted ("contact 3 people" is none either). RE2 has no
// lookahead: what follows is checked after each match.
var (
	labelPhrase = regexp.MustCompile(`(?i)\b(?:(the )?(?:candidates|contacts) (\d{1,3}(?:\s*(?:,|,? and|,? or|&)\s*\d{1,3})+)|(the |a )?(?:candidate|contact) (\d{1,3}))\b`)
	unitAfter   = regexp.MustCompile(`(?i)^\s*(?:%|(?:years?|yrs?|months?|weeks?|days?|hours?|minutes?|times?|x)\b)`)
	whomAfter   = regexp.MustCompile(`(?i)^\s*(?:more|new|other|of (?:them|these|those)|(?:[a-z]+ )?(?:candidates?|contacts?|people|persons?|clients?|companies|leads?))\b`)
	labelNumber = regexp.MustCompile(`\d{1,3}`)
)

// labelMatches are the label phrases of a text ([start, end, ...submatches]),
// those followed by a unit, or by whom to contact, left out.
func labelMatches(text string) [][]int {
	var out [][]int
	for _, m := range labelPhrase.FindAllStringSubmatchIndex(text, -1) {
		if after := text[m[1]:]; !unitAfter.MatchString(after) && (!ofContact(text, m) || !whomAfter.MatchString(after)) {
			out = append(out, m)
		}
	}
	return out
}

// ofContact reports a label phrase of a client's contact ("Contact 3").
func ofContact(text string, m []int) bool {
	return strings.Contains(strings.ToLower(text[m[0]:m[1]]), "contact")
}

// relabel writes an earlier text's "Candidate n" and "Contact n" (labels
// was) with the labels now: unchanged while they did not start again; else
// each through who it was to their label now, or "a candidate" when they have
// none. One pass, so 2 → 3 and 3 → 2 swap.
func relabel(text string, was, now Labels) string {
	if !Restarted(was, now) {
		return text
	}
	to := func(n string, contact bool) (string, bool) {
		i, err := strconv.Atoi(n)
		if err != nil || i < 1 || i > len(was) || isKind(was[i-1], ScreenContact) != contact {
			return "", false
		}
		at := slices.Index(now, was[i-1])
		return strconv.Itoa(at + 1), at >= 0
	}
	var b strings.Builder
	last := 0
	for _, m := range labelMatches(text) {
		b.WriteString(text[last:m[0]])
		last = m[1]
		contact := ofContact(text, m)
		if m[4] >= 0 { // several
			list, ok := text[m[4]:m[5]], true
			mapped := labelNumber.ReplaceAllStringFunc(list, func(n string) string {
				v, good := to(n, contact)
				ok = ok && good
				return v
			})
			if !ok {
				b.WriteString(map[bool]string{true: "some contacts", false: "some candidates"}[contact])
				continue
			}
			b.WriteString(text[m[0]:m[4]] + mapped)
			continue
		}
		if v, ok := to(text[m[8]:m[9]], contact); ok {
			b.WriteString(text[m[0]:m[8]] + v)
		} else {
			b.WriteString(map[bool]string{true: "a contact", false: "a candidate"}[contact])
		}
	}
	b.WriteString(text[last:])
	return b.String()
}
