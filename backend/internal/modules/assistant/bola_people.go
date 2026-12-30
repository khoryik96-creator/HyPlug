package assistant

// Who a chat answer's labels are, for its reader (1.215.0), and how to reach
// them (1.301.0). The AI is never given a phone number or an email: where one
// is asked for it writes [phone of Contact 3] or [email of Candidate 2], and
// HyPlug puts what is saved there whenever the answer is read. The answer
// itself keeps those words, so no number goes to the AI with a later question.

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Ways are how to reach someone, as saved.
type Ways struct{ Phones, Emails []string }

var wayAsked = regexp.MustCompile(`(?i)\[\s*((?:mobile |phone )?(?:phone|mobile|number)|(?:e-?mail)(?: address)?)s?\s+(?:of|for)\s+(candidate|contact)\s+(\d{1,4})\s*\]`)

// peopleNamed are the names behind the labels of chat answers, as p may see
// them now (someone they may not see, or removed, is left out: shown as "a
// candidate"), with the phone numbers and emails the answers ask for put in.
func (s *Service) peopleNamed(ctx context.Context, tx pgx.Tx, p authz.Principal, answers ...*store.AssistantAnswer) (map[string]string, error) {
	var ids, reach []string
	seen := map[string]bool{} // 20 answers of up to 700 people each, read again every second while one waits
	for _, a := range answers {
		for _, id := range a.People {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	if len(ids) == 0 || s.deps.Desk == nil {
		return map[string]string{}, nil
	}
	names, err := s.deps.Desk.Names(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	names = namesFor(p, names)
	for _, a := range answers {
		for _, m := range wayAsked.FindAllStringSubmatch(deref(a.Answer), -1) {
			if id := whoIsMeant(m, a.People); names[id] != "" && !slices.Contains(reach, id) {
				reach = append(reach, id)
			}
		}
	}
	var ways map[string]Ways
	if len(reach) > 0 {
		if ways, err = s.deps.Desk.Ways(ctx, tx, reach); err != nil {
			return nil, err
		}
	}
	for _, a := range answers {
		if a.Answer != nil && wayAsked.MatchString(*a.Answer) {
			a.Answer = ptr(withWays(*a.Answer, a.People, ways))
		}
	}
	return names, nil
}

// whoIsMeant is the id of the person a match of wayAsked names ("": nobody of
// that kind has the number).
func whoIsMeant(m []string, people Labels) string {
	n, err := strconv.Atoi(m[3])
	if err != nil || n < 1 || n > len(people) || isKind(people[n-1], ScreenContact) != strings.EqualFold(m[2], "contact") {
		return ""
	}
	return people[n-1]
}

// withWays puts what is saved where an answer asks for a phone or an email
// (ways: of those its reader may see).
func withWays(answer string, people Labels, ways map[string]Ways) string {
	return wayAsked.ReplaceAllStringFunc(answer, func(asked string) string {
		m := wayAsked.FindStringSubmatch(asked)
		w, seen := ways[whoIsMeant(m, people)]
		saved, what := w.Phones, "phone number"
		if strings.HasPrefix(strings.ToLower(m[1]), "e") {
			saved, what = w.Emails, "email"
		}
		switch {
		case !seen:
			return "(" + what + " not shown)"
		case len(saved) == 0:
			return "(no " + what + " saved)"
		}
		return strings.Join(saved, " / ")
	})
}

// namesFor are the names p may see: a candidate's with candidates:read, a
// client's contact's with contacts:read. One left out shows as "a candidate"
// or "a contact".
func namesFor(p authz.Principal, names map[string]string) map[string]string {
	out := make(map[string]string, len(names))
	for id, n := range names {
		need := api.PermissionCandidatesRead
		if isKind(id, ScreenContact) {
			need = api.PermissionContactsRead
		}
		if p.Can(need) {
			out[id] = n
		}
	}
	return out
}
