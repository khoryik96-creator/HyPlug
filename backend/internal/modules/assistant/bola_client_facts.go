package assistant

// Bola answers what is saved of a client (1.299.0): "what rate did we sign
// with Northwind?", "what are Northwind's benefits?". A question that asks
// only that is answered by HyPlug itself, at once and with the AI off too:
// a sentence that names the client, and under it their terms or benefits,
// which the web app reads as they are saved (companies:read), so no fee is
// kept with the chat. A question that asks more goes to the AI, with the
// same under its answer; the AI sees the benefits' words, never a fee.

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// SavedOfClient is a benefit, or a step before an offer, that is filled in
// for a client: its key, its name in the agency's list and what it says.
type SavedOfClient struct{ Key, Label, Text string }

// ClientSaved is what is filled in of a client's benefits and of the steps
// before an offer.
type ClientSaved struct{ Benefits, Steps []SavedOfClient }

// Clientele finds clients and what is saved of them, in the caller's
// transaction and as the user may see it (the companies module's).
type Clientele interface {
	// MayRead reports whether the user may see companies at all.
	MayRead(p authz.Principal) bool
	// BegunIn are the companies whose name begins with a word of text.
	BegunIn(ctx context.Context, tx pgx.Tx, text string) ([]NamedClient, error)
	// SpeltLike are the companies spelt much like name, the closest first.
	SpeltLike(ctx context.Context, tx pgx.Tx, name string) ([]NamedClient, error)
	// On is the client of the job, company or contact of a page (false: none
	// that the user may see).
	On(ctx context.Context, tx pgx.Tx, p authz.Principal, page Screen) (NamedClient, bool, error)
	// WithSaved are the same clients, each with what is saved of it.
	WithSaved(ctx context.Context, tx pgx.Tx, of []NamedClient) ([]NamedClient, error)
	// Benefits are a client's benefits and steps that are filled in.
	Benefits(ctx context.Context, tx pgx.Tx, companyID string) (ClientSaved, error)
}

const (
	clientAskWords    = 40        // a longer message is no such question: a pasted email, a job description
	clientFollowWords = 8         // "and Bluewater?": a short one asks the same of another client
	clientFollow      = time.Hour // how long after
	clientTurnsBack   = 3         // questions back in which a client was named: "their"
	clientsAsked      = 3         // clients answered at once
)

// clientFacts is what a chat question asks of what is saved of a client.
type clientFacts struct {
	question string
	said     []string // its words
	ask      ClientAsk
	of       []NamedClient          // whose are asked, at most clientsAsked
	more     []NamedClient          // the others named
	saved    map[string]ClientSaved // of those whose benefits are asked, by their id
	pick     []NamedClient          // more than one client of that name: which one is meant
	called   string                 // the name as typed, when it was taken for one spelt otherwise
	notRead  bool                   // the user may not see companies
	again    bool                   // of the clients just answered: "show me the full list"
	looksUp  bool                   // the AI can look things up: it compares all clients' terms (1.301.0)
	several  bool                   // the AI's last answer named several clients: it knows whose are meant
}

// clientFactsOf reads what a chat question asks of what is saved of a client
// (nil: nothing of the kind).
func (s *Service) clientFactsOf(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question) (*clientFacts, error) {
	question, book := deref(q.Question), s.deps.Clientele
	said := askWords(question)
	if book == nil || q.Editing != "" || q.Dropped || len(said) == 0 || len(said) > clientAskWords || AsksToExport(question) || len(q.HowTo) > 0 && ExplainsHow(question) {
		return nil, nil //nolint:nilnil // no such question
	}
	ask := AskOfClient(said, nil)
	if !ask.Any() && len(said) > clientFollowWords && !asksForMore(said) {
		return nil, nil //nolint:nilnil // no such question
	}
	if !book.MayRead(p) {
		if !ask.Any() || !ask.Outright {
			return nil, nil //nolint:nilnil // maybe not about a client
		}
		return &clientFacts{question: question, said: said, ask: ask, notRead: true}, nil
	}
	rows, err := store.New(tx).ListAnswers(ctx, store.ListAnswersParams{SubjectType: SubjectChat, SubjectID: p.UserID})
	if err != nil {
		return nil, err
	}
	rows = slices.DeleteFunc(rows, func(r store.AssistantAnswer) bool { return r.Question == nil || time.Since(r.CreatedAt) > clientFollow })
	before := askedBefore(rows)
	if !ask.Any() && !before.which && len(before.clients) == 0 {
		return nil, nil //nolint:nilnil // no such question, nor an answer to one of Bola's
	}
	question, found, err := begunIn(ctx, tx, book, question)
	if err != nil {
		return nil, err
	}
	said = askWords(question)
	named, taken := ClientsNamed(said, found)
	if before.which {
		if found, err = book.BegunIn(ctx, tx, deref(rows[0].Answer)); err != nil {
			return nil, err
		}
		before.choice = offeredIn(deref(rows[0].Answer), found)
		if one := pickedFrom(said, before.choice); len(one) > 0 { // "the transport one": not what is asked, nor a client that begins so
			named, taken = []clientSpan{{of: one}}, slices.Repeat([]bool{true}, len(said))
		}
	}
	if len(named) == 0 && (q.Page != nil || len(q.WhatsNew) > 0) { // about the page the companion read, or HyPlug's own news
		return nil, nil //nolint:nilnil // no client is named
	}
	ask = AskOfClient(said, taken)
	again := !ask.Any() && before.benefits && len(named) == 0 && asksForMore(said)
	if again { // "show me the full list", of the benefits just shown in short
		ask = ClientAsk{Benefits: true, Outright: true, Points: true, Full: true}
	}
	if !ask.Any() { // "and Bluewater?", or only the name after "Which client?"
		goesOn := len(named) > 0 && len(ask.Rest) == 0 && (before.which || onlyNames(said, taken)) || len(named) == 0 && before.which && (len(ask.Rest) > 0 || ask.Points || ask.Here)
		if !goesOn { // "how many placements at Northwind?"
			return nil, nil //nolint:nilnil // no such question
		}
		asks, err := askedAgain(ctx, tx, book, rows, before)
		if err != nil || !asks.Any() {
			return nil, err
		}
		asks.Rest, asks.restAt, asks.Points, asks.Here, asks.Ours, asks.Many, asks.Outright = ask.Rest, ask.restAt, ask.Points, ask.Here, ask.Ours, ask.Many, true
		ask = asks
	}
	f := &clientFacts{question: question, said: said, ask: ask, again: again, looksUp: s.deps.Door != nil}
	switch {
	case len(named) > 0:
		if !ask.Clear() {
			return nil, nil //nolint:nilnil // about a job or a person
		}
		err = f.take(ctx, tx, book, named...)
	case q.OnPage != "" && len(before.clients) == 0 && !before.which && !ask.Here && !ask.Ours && !ask.Fee: // "what benefits do they get now?" on a candidate's page
		return nil, nil //nolint:nilnil // about the candidate
	default:
		if !ask.Outright && !ask.Points && !ask.Here && ask.By == "" { // "hybrid", "insurance": of no client, but right after an answer about one
			if len(before.clients) == 0 || len(ask.Rest) > 0 || slices.Contains(said, "my") || q.OnPage != "" && !follows(said) {
				return nil, nil //nolint:nilnil // about a job or a person
			}
			f.ask.Points = true // "and the medical?"
		}
		if err = f.find(ctx, tx, p, book, q, before, rows); err == nil && !f.settled(true) {
			return nil, nil //nolint:nilnil // about no client: "is 18% a normal fee?", "what is the EPF percentage?"
		}
	}
	if err != nil {
		return nil, err
	}
	if ask.Benefits {
		f.saved = make(map[string]ClientSaved, len(f.of))
		for _, c := range f.of {
			if f.saved[c.ID], err = book.Benefits(ctx, tx, c.ID); err != nil {
				return nil, err
			}
		}
	}
	return f.sure(), nil
}

// begunIn are the clients a text may name, those typed with an "s" and no
// apostrophe too ("northwinds benefits"), and the text with it put there.
func begunIn(ctx context.Context, tx pgx.Tx, book Clientele, text string) (string, []NamedClient, error) {
	found, err := book.BegunIn(ctx, tx, text+" "+lessTheirS(text))
	if err != nil {
		return "", nil, err
	}
	names := make([]string, len(found))
	for i, c := range found {
		names[i] = c.Core
	}
	return withTheirS(text, names), found, nil
}

// withNames is a question with the names of the clients it was found to mean,
// for the rest that it asks of them: "nothwinds jobs and benefits", "their
// benefits and their open jobs".
func (f *clientFacts) withNames(question string) string {
	if f == nil {
		return question
	}
	for _, c := range f.of {
		question += "\n" + c.Name
	}
	return question
}

// sure leaves out what the question may not have meant, now that the clients
// are known (nil: all of it). A word that may be about a job or a person
// ("training") counts beside others only where a client's benefits have it;
// an amount asks nothing more, nor does a comparison of terms: the AI sees none.
func (f *clientFacts) sure() *clientFacts {
	if len(f.of) == 0 {
		return f
	}
	if f.ask.Terms && !f.ask.Benefits {
		f.ask.leaveOut(func(w string) bool { return isAmount(w) || besideCompared[w] && len(f.of) > 1 })
	} else if !slices.ContainsFunc(f.ask.Rest, func(w string) bool { return !isAmount(w) }) { // "is it 13% EPF?"
		f.ask.leaveOut(isAmount)
	}
	if f.ask.Outright || len(f.ask.Rest) == 0 {
		return f
	}
	f.ask.Terms = false
	f.of = slices.DeleteFunc(f.of, func(c NamedClient) bool { return len(f.rowsAsked(c)) == 0 })
	if len(f.of) == 0 {
		return nil
	}
	return f
}

// take adds the clients named, each once; where a name may be more than one
// client's, the one with what is asked for saved, else it asks which.
func (f *clientFacts) take(ctx context.Context, tx pgx.Tx, book Clientele, named ...clientSpan) error {
	for _, span := range named {
		one, err := f.oneOf(ctx, tx, book, span)
		switch {
		case err != nil:
			return err
		case len(one) > 1:
			f.pick = append(f.pick, slices.DeleteFunc(slices.Clone(one), func(c NamedClient) bool { return isAmong(f.pick, c) })...)
		case len(one) == 0 || isAmong(f.of, one[0]) || isAmong(f.more, one[0]):
		case len(f.of) == clientsAsked:
			f.more = append(f.more, one[0])
		default:
			f.of = append(f.of, one[0])
		}
	}
	return nil
}

func isAmong(of []NamedClient, one NamedClient) bool {
	return slices.ContainsFunc(of, func(c NamedClient) bool { return c.ID == one.ID })
}

func (f *clientFacts) oneOf(ctx context.Context, tx pgx.Tx, book Clientele, span clientSpan) ([]NamedClient, error) {
	var err error
	if span.of, err = book.WithSaved(ctx, tx, span.of); err != nil {
		return nil, err
	}
	return span.oneOf(f.ask), nil
}

// typed are words of the question as they were typed: "Nothwind".
func (f *clientFacts) typed(run wordRun) string { return asTyped(withPercent(f.question), f.said, run) }

// find looks for the client a question means without naming one HyPlug
// knows: one of those just asked to pick from, one spelt much like the name,
// the one the chat was about, or the one whose page is open.
func (f *clientFacts) find(ctx context.Context, tx pgx.Tx, p authz.Principal, book Clientele, q Question, before askedOfClient, rows []store.AssistantAnswer) error {
	if one := pickedFrom(f.ask.Rest, before.choice); len(one) > 0 { // "the benefits of the air one", after "Northwind Air or Northwind Trading?"
		f.ask.Rest, f.ask.restAt = nil, nil
		return f.take(ctx, tx, book, clientSpan{of: one})
	}
	if f.ask.Many { // "the rates of all our clients"
		return nil
	}
	if f.ask.Points || f.ask.Here || len(f.ask.Rest) == 0 && f.ask.By == "" {
		return f.meant(ctx, tx, p, book, q, before, rows)
	}
	run, ok := f.nameLeft()
	if !ok { // never the one whose page is open: "the rate we signed with Foobar"
		return nil
	}
	called := strings.Join(f.said[run.from:run.to], " ")
	near, err := book.SpeltLike(ctx, tx, called)
	if err != nil {
		return err
	}
	if near = spelt(called, near); len(near) > 0 {
		f.called = f.typed(run)
		f.ask.leaveOutRun(run)
	}
	return f.take(ctx, tx, book, clientSpan{of: near})
}

// meant takes the client whose page is open or, for "their" and "and the
// benefits?", the one the chat was about just before (or all it showed at
// once); else the other of the two, else the page the chat read last.
func (f *clientFacts) meant(ctx context.Context, tx pgx.Tx, p authz.Principal, book Clientele, q Question, before askedOfClient, rows []store.AssistantAnswer) error {
	focusRows, err := store.New(tx).ChatFocus(ctx, p.UserID)
	if err != nil {
		return err
	}
	var read, then *FocusRecord // the page the chat read last, and the one open then
	if focus, fresh := LastFocus(focusRows, time.Now()); fresh {
		if read, then = focus.Screen, focus.Open; then == nil {
			then = read
		}
	}
	open, clients := screenRecord(q.Screen), before.clients
	for i, r := range rows[:min(len(rows), clientTurnsBack)] { // else the one that the last questions named
		if len(clients) > 0 || f.several {
			break
		}
		question, found, err := begunIn(ctx, tx, book, *r.Question)
		if err != nil {
			return err
		}
		if named, _ := ClientsNamed(askWords(question), found); len(named) == 1 && len(named[0].of) == 1 {
			clients = []*FocusRecord{{Kind: ScreenCompany, ID: named[0].of[0].ID}}
		} else if len(named) == 0 && i == 0 && r.Model != nil && f.looksUp { // "and their guarantee?", after "the highest is 25%, with Northwind"
			if clients, err = saidIn(ctx, tx, book, deref(r.Answer)); err != nil {
				return err
			}
			if f.several = len(clients) > 1; f.several {
				clients, read = nil, nil
			}
		}
	}
	about := [][]*FocusRecord{{open}, clients, {read}}
	if f.again || !f.ask.Here && (follows(f.said) || f.ask.Points && (open == nil || then != nil && *open == *then)) { // another page opened since: "their" is that one's
		about = [][]*FocusRecord{clients, {open}, {read}}
	}
	for _, records := range about {
		for _, r := range records {
			if r == nil {
				continue
			}
			c, ok, err := book.On(ctx, tx, p, Screen{Type: r.Kind, ID: r.ID})
			if err != nil {
				return err
			}
			if ok {
				if err := f.take(ctx, tx, book, clientSpan{of: []NamedClient{c}}); err != nil {
					return err
				}
			}
		}
		if len(f.of) > 0 {
			break
		}
	}
	return nil
}

// saidIn are the clients that an answer of the AI's names, each once.
func saidIn(ctx context.Context, tx pgx.Tx, book Clientele, answer string) (out []*FocusRecord, err error) {
	found, err := book.BegunIn(ctx, tx, answer)
	if err != nil {
		return nil, err
	}
	spans, _ := ClientsNamed(askWords(answer), found)
	for _, span := range spans {
		for _, c := range span.of {
			if !slices.ContainsFunc(out, func(r *FocusRecord) bool { return r.ID == c.ID }) {
				out = append(out, &FocusRecord{Kind: ScreenCompany, ID: c.ID})
			}
		}
	}
	return out, nil
}

// askedOfClient is what the chat's last answer showed of a client.
type askedOfClient struct {
	terms, benefits bool
	clients         []*FocusRecord // whose, at most clientsAsked
	which           bool           // it asked which client is meant
	choice          []NamedClient  // and from which to pick, when it named any
}

// askedBefore is that of the newest answer (rows newest first).
func askedBefore(rows []store.AssistantAnswer) askedOfClient {
	var out askedOfClient
	if len(rows) == 0 {
		return out
	}
	if out.which = asksWhich(rows[0]); out.which {
		return out
	}
	var of []string
	for _, a := range actionsToAPI(rows[0].Actions) {
		if a.CompanyId == nil {
			continue
		}
		switch a.Kind { //nolint:exhaustive // Bola's offers for a candidate show nothing of a client
		case api.AssistantActionKindClientTerms:
			out.terms = true
		case api.AssistantActionKindClientBenefits:
			out.benefits = true
		default:
			continue
		}
		if !slices.Contains(of, *a.CompanyId) {
			of = append(of, *a.CompanyId)
		}
	}
	for _, id := range of {
		out.clients = append(out.clients, &FocusRecord{Kind: ScreenCompany, ID: id})
	}
	return out
}

// asksWhich reports an answer of HyPlug's own that asks which client is meant.
func asksWhich(r store.AssistantAnswer) bool {
	return r.Model == nil && r.Status == "done" && (strings.HasPrefix(deref(r.Answer), whichClient) || strings.HasPrefix(deref(r.Answer), onlyAICompares))
}

// askedAgain is what a message that only says whose asks for once more ("and
// Harmoni?", "the marine one"): what the last question that asked something
// of a client did. In its own words, not by the rows shown for them: an
// agency's own row ("Parking") is called otherwise at the next client.
func askedAgain(ctx context.Context, tx pgx.Tx, book Clientele, rows []store.AssistantAnswer, before askedOfClient) (ClientAsk, error) {
	shown := ClientAsk{Terms: before.terms, Benefits: before.benefits}
	for i := range rows {
		if was := askedBefore(rows[i:]); !was.which && len(was.clients) == 0 { // of something else: what is before it is over
			break
		}
		if i+1 < len(rows) && picks(rows[i], rows[i+1]) {
			continue
		}
		question, found, err := begunIn(ctx, tx, book, *rows[i].Question)
		if err != nil {
			return ClientAsk{}, err
		}
		said := askWords(question)
		_, taken := ClientsNamed(said, found)
		ask := AskOfClient(said, taken)
		switch {
		case !ask.Any(): // "and Northwind?", itself
		case before.which:
			return ask, nil
		default:
			shown.Items, shown.Things, shown.Full = ask.Items, ask.Things, ask.Full
			return shown, nil
		}
	}
	return shown, nil
}

// picks reports a question that only picked from the clients the answer
// before it asked to: "transport", after "Suria Foods or Suria Transport?".
func picks(r, before store.AssistantAnswer) bool {
	offered, any := strings.CutPrefix(deref(before.Answer), whichClient+": ")
	return any && asksWhich(before) && len(pickedFrom(askWords(*r.Question), []NamedClient{{Name: offered}})) > 0
}

// answerOwn saves the answer HyPlug gives itself, done at once: no AI is
// asked and nothing of the allowance is used.
func (s *Service) answerOwn(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, f *clientFacts) (store.AssistantAnswer, error) {
	var none store.AssistantAnswer
	qs := store.New(tx)
	focusRows, err := qs.ChatFocus(ctx, p.UserID)
	if err != nil {
		return none, err
	}
	prev, fresh := LastFocus(focusRows, time.Now())
	var about *Screen
	if len(f.of) == 1 { // "their benefits?" next means this client
		about = &Screen{Type: ScreenCompany, ID: f.of[0].ID}
	}
	next := NextFocus(prev, fresh, q, nil, about, &OnScreen{}, Refer{}, q.Page != nil)
	next.Open = screenRecord(q.Screen)
	offers, err := offersJSON(f.offers())
	if err != nil {
		return none, err
	}
	answer, known := f.answer(), deref(CleanChat(q.Question, redact.Identity{}))
	if len(f.ask.Rest) > 0 { // asked while the AI is off: nobody read whom its other words name, so it is no earlier turn for the AI later
		known = ""
	}
	out, err := qs.InsertOwnAnswer(ctx, store.InsertOwnAnswerParams{
		SubjectType: q.SubjectType, SubjectID: q.SubjectID, Kind: q.Kind, Question: q.Question, Answer: &answer, Actions: offers,
		Focus: marshalFocus(next), QuestionAi: clipPtr(known, 1200),
	})
	if err != nil {
		return none, err
	}
	if err := expireChat(ctx, tx, p, out); err != nil {
		return none, err
	}
	return out, audit.Record(ctx, tx, audit.Entry{
		Action: "assistant.asked", EntityType: "assistant_answer", EntityID: out.ID,
		Changes: map[string]any{"subjectType": q.SubjectType, "subjectId": q.SubjectID, "kind": q.Kind},
	})
}
