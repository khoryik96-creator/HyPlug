package assistant

// Who and which clients a text names (1.301.0): a candidate or a client's
// contact called by their whole name, in a question or in what someone wrote
// (a note, an email, a calendar entry), is found in HyPlug and goes to the AI
// as their label; a client's name stays whole (bola_text.go).

import (
	"context"
	"maps"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// writtenRuns is how many possible names of a text are looked for.
const writtenRuns = 500

// lineage are words inside a name that are written small.
var lineage = wordSet(`bin binti binte bte bt al ap a/l a/p s/o d/o de da van der von`)

// WrittenNames are the runs of two to six words of a text that may be a whole
// name, as NameRuns are a question's: here each begins with a capital
// ("spoke to Dana Lim about it"), or is of lineage ("Nurul binti Hassan").
func WrittenNames(text string) []string {
	var out []string
	seen := map[string]bool{}
	add := func(names ...string) {
		for _, n := range names {
			if !seen[n] && len(out) < writtenRuns {
				seen[n] = true
				out = append(out, n)
			}
		}
	}
	var run []string
	flush := func() {
		for len(run) > 0 && lineage[strings.ToLower(run[len(run)-1])] {
			run = run[:len(run)-1]
		}
		if n := len(run); n >= 2 && n <= nameRunMax {
			add(surnameMoved(run)...)
		}
		for i := range run {
			for n := 2; n <= nameRunMax && i+n <= len(run); n++ {
				add(strings.Join(run[i:i+n], " "))
			}
		}
		run = nil
	}
	for _, f := range strings.Fields(text) {
		w := strings.TrimFunc(f, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsMark(r) })
		if at := strings.Index(f, w); at > 0 {
			flush() // "(Dana", "- Dana"
		}
		first, _ := utf8.DecodeRuneInString(w)
		switch {
		case w == "":
			flush()
			continue
		case len(run) > 0 && lineage[strings.ToLower(w)], unicode.IsLetter(first) && !unicode.IsLower(first):
			run = append(run, strings.TrimSuffix(strings.TrimSuffix(w, "'s"), "’s"))
		default:
			flush()
			continue
		}
		if !strings.HasSuffix(f, w) {
			flush() // "Dana Lim, Mei Tan"
		}
	}
	flush()
	return out
}

// postWords are words a record may be saved under in place of a name ("HR
// Manager"): someone called by these alone is not meant by them.
var postWords = wordSet(`hr human resource resources department dept manager management director executive officer admin administrator assistant office
	finance sales marketing general line enquiry enquiries reception receptionist team recruiter recruitment talent acquisition head people operations
	account accounts accounting procurement purchasing engineering the of and test candidate contact contacts company client unknown name no na tbc tba first last new`)

// named are the candidates and contacts called by one of these names, as the
// caller may see them.
func (s *Service) named(ctx context.Context, tx pgx.Tx, p authz.Principal, names []string) (map[string]string, error) {
	names = slices.DeleteFunc(names, func(n string) bool {
		return !slices.ContainsFunc(words(n), func(w string) bool { return !postWords[w] })
	})
	if s.deps.Desk == nil || len(names) == 0 {
		return nil, nil
	}
	found, err := s.deps.Desk.Called(ctx, tx, names)
	return namesFor(p, found), err
}

// calledIn labels whom a question calls by their whole name: a client's
// contact, and a candidate past the few that were read for it.
func (s *Service) calledIn(ctx context.Context, tx pgx.Tx, p authz.Principal, question string, desk *Desk, out *chat) error {
	called, err := s.named(ctx, tx, p, NameRuns(question))
	if err != nil {
		return err
	}
	for _, id := range slices.Sorted(maps.Keys(called)) {
		if desk.Names == nil {
			desk.Names = map[string]string{}
		}
		desk.Names[id] = called[id]
		if !slices.Contains(out.labels, id) && len(out.labels) < labelsMax {
			out.labels = append(slices.Clone(out.labels), id)
		}
	}
	return nil
}

// clientsIn are the clients that texts may name, by HyPlug's list, for
// someone who may read it.
func (s *Service) clientsIn(ctx context.Context, tx pgx.Tx, p authz.Principal, texts ...string) ([]string, error) {
	book := s.deps.Clientele
	if book == nil || !book.MayRead(p) {
		return nil, nil
	}
	found, err := book.BegunIn(ctx, tx, strings.Join(texts, "\n"))
	out := make([]string, len(found))
	for i, c := range found {
		out[i] = c.Name
	}
	return out, err
}

// askedLately are the chat's last questions (rows newest first), those that
// may go with this one, as the AI saw them.
func askedLately(rows []store.AssistantAnswer) []string {
	var out []string
	for _, r := range rows[:min(len(rows), 2*chatTurns)] {
		if q := r.QuestionAi; q != nil {
			out = append(out, *q)
		} else {
			out = append(out, deref(r.Question))
		}
	}
	return out
}

// finder is how a look-up finds whom and which clients a text names.
type finder func(ctx context.Context, text string) (people map[string]string, clients []string, err error)

func (s *Service) finderFor(p authz.Principal) finder {
	return func(ctx context.Context, text string) (people map[string]string, clients []string, err error) {
		err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
			if people, err = s.named(ctx, tx, p, WrittenNames(text)); err != nil {
				return err
			}
			clients, err = s.clientsIn(ctx, tx, p, text)
			return err
		})
		return people, clients, err
	}
}

// meet finds whom and which clients the texts of a look-up name, before any
// of it is written for the AI.
func (l *looker) meet(ctx context.Context, texts ...string) error {
	text := strings.TrimSpace(strings.Join(texts, "\n"))
	if l.find == nil || text == "" {
		return nil
	}
	people, clients, err := l.find(ctx, text)
	if err != nil {
		return err
	}
	for _, id := range slices.Sorted(maps.Keys(people)) {
		l.person(id, people[id])
	}
	for _, c := range clients {
		l.keep(c)
	}
	return nil
}
