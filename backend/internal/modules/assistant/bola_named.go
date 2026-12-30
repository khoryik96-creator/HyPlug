package assistant

// Who and which clients a text names (1.301.0): a candidate or a client's
// contact called by their whole name, in a question or in what someone wrote
// (a note, an email, a calendar entry), is found in HyPlug and goes to the AI
// as their label; a client's name stays whole (bola_text.go).

import (
	"context"
	"fmt"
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

// named are the candidates and contacts called by one of these names, that
// tx may read.
func (s *Service) named(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error) {
	names = slices.DeleteFunc(names, func(n string) bool {
		return !slices.ContainsFunc(words(n), func(w string) bool { return !postWords[w] })
	})
	if s.deps.Desk == nil || len(names) == 0 {
		return map[string]string{}, nil
	}
	return s.deps.Desk.Called(ctx, tx, names)
}

// calledIn labels whom a question calls by their whole name: a client's
// contact, and a candidate past the few that were read for it.
func (s *Service) calledIn(ctx context.Context, tx pgx.Tx, p authz.Principal, question string, desk *Desk, out *chat) error {
	called, err := s.named(ctx, tx, NameRuns(question))
	if err != nil {
		return err
	}
	called = namesFor(p, called)
	out.alike = alikeIn(called)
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

// alikeIn are the ids of those who share their whole name, in whichever
// order it is written, for each name that more than one has.
func alikeIn(called map[string]string) [][]string {
	of := map[string][]string{}
	for _, id := range slices.Sorted(maps.Keys(called)) {
		name := words(called[id])
		slices.Sort(name)
		key := strings.Join(name, " ")
		of[key] = append(of[key], id)
	}
	var out [][]string
	for _, key := range slices.Sorted(maps.Keys(of)) {
		if len(of[key]) > 1 {
			out = append(out, of[key])
		}
	}
	return out
}

// AlikeTitle is the section that says whom a name in the question may mean
// (the AI is told how to go by it: assistant_ask.py, DESK).
const AlikeTitle = "People of the same name"

// AlikeSections say that a name typed in the question is more than one
// person's: only the first one's label can stand in its place there, and
// what is saved of one must never be given as another's.
func AlikeSections(alike [][]string, labels Labels) []Section {
	var lines []string
	for _, ids := range alike {
		var who []string
		for _, id := range ids {
			if slices.Contains(labels, id) {
				who = append(who, labels.of(id))
			}
		}
		if n := len(who); n > maxListed {
			who = append(who[:maxListed], fmt.Sprintf("%d more", n-maxListed))
		}
		if len(who) > 1 {
			lines = append(lines, "- "+joinAnd(who)+" have the same name, and the recruiter typed it: any of them may be meant")
		}
	}
	if len(lines) == 0 {
		return nil
	}
	return []Section{{Title: AlikeTitle, Text: strings.Join(lines, "\n")}}
}

// withAlike are the contacts a question names, with those who share a name
// it calls someone by.
func withAlike(contacts []string, alike [][]string) []string {
	for _, id := range slices.Concat(alike...) {
		if isKind(id, ScreenContact) && !slices.Contains(contacts, id) {
			contacts = append(contacts, id)
		}
	}
	return contacts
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

// inText is whom, by id, and which clients a text names.
type inText struct {
	people  map[string]string
	hidden  map[string]string // those the recruiter may not see: a colleague's candidate, in a note on a client
	clients []string
}

// whoIsIn finds who and what a text names, in p's transaction.
func (s *Service) whoIsIn(ctx context.Context, tx pgx.Tx, p authz.Principal, text string) (inText, error) {
	var found inText
	err := database.AsSystem(ctx, tx, p.TenantID, func() (err error) {
		found.hidden, err = s.named(ctx, tx, WrittenNames(text))
		return err
	})
	if err != nil {
		return found, err
	}
	if len(found.hidden) > 0 {
		theirs, err := s.deps.Desk.Names(ctx, tx, slices.Collect(maps.Keys(found.hidden)))
		if err != nil {
			return found, err
		}
		found.people = namesFor(p, theirs)
		maps.DeleteFunc(found.hidden, func(id, _ string) bool { return found.people[id] != "" })
	}
	found.clients, err = s.clientsIn(ctx, tx, p, text)
	return found, err
}

// meetIn has the desk know whom these texts name, beside those it knows
// already: Named when the recruiter may see them, else Hidden.
func (s *Service) meetIn(ctx context.Context, tx pgx.Tx, p authz.Principal, desk *Desk, texts ...string) error {
	text := strings.TrimSpace(strings.Join(texts, "\n"))
	if text == "" {
		return nil
	}
	found, err := s.whoIsIn(ctx, tx, p, deskText(*desk, nil).put(text, false)) // those it knows need no search
	if err != nil {
		return err
	}
	if desk.Names == nil {
		desk.Names = map[string]string{}
	}
	if desk.Hidden == nil {
		desk.Hidden = map[string]string{}
	}
	maps.Copy(desk.Names, found.people)
	maps.Copy(desk.Hidden, found.hidden)
	desk.Named = append(desk.Named, slices.Sorted(maps.Keys(found.people))...)
	desk.Clients = append(slices.Clone(desk.Clients), found.clients...)
	return nil
}

// finder is how a look-up finds who and what a text names.
type finder func(ctx context.Context, text string) (inText, error)

func (s *Service) finderFor(p authz.Principal) finder {
	return func(ctx context.Context, text string) (found inText, err error) {
		err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) (err error) {
			found, err = s.whoIsIn(ctx, tx, p, text)
			return err
		})
		return found, err
	}
}

// meet finds whom and which clients the texts of a look-up name, before any
// of it is written for the AI: every text people wrote goes through here
// (TestNoLookUpNamesAnyone). Someone the recruiter may not see has no label,
// and is not named either: "a candidate".
func (l *looker) meet(ctx context.Context, texts ...string) error {
	text := strings.TrimSpace(strings.Join(texts, "\n"))
	if l.find == nil || text == "" {
		return nil
	}
	found, err := l.find(ctx, text)
	if err != nil {
		return err
	}
	for _, id := range slices.Sorted(maps.Keys(found.people)) {
		l.person(id, found.people[id])
	}
	for id, name := range found.hidden {
		if l.names[id] == "" {
			l.names[id], l.cleaner = name, nil
		}
	}
	for _, c := range found.clients {
		l.keep(c)
	}
	return nil
}
