package assistant

// HyPlug's own first look (1.301.0): a question that plainly asks for what a
// look-up gives ("how many contacts do we have at Northwind?") has it looked
// up before the AI is asked at all: that is quicker than the AI asking for
// it, and surer. Small word rules only; what they miss, the AI asks for.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const firstPeople = 3 // candidates whose pay HyPlug looks up by itself

// Words that say what is asked of a client, a candidate, or HyPlug as a whole.
var (
	contactAsk = wordSet(`contact contacts pic hr hod know reach phone phones telephone mobile email emails whatsapp`)
	whoAsk     = wordSet(`who whom whose who's whos anyone anybody someone person people`)
	roleAsk    = wordSet(`manager managers director directors head heads boss charge call ring talk speak maker makers`)
	feeAsk     = wordSet(`rate rates fee fees percent percentage terms guarantee guarantees billing billed bill invoice invoiced invoices revenue earned commission charge charges`)
	giveAsk    = wordSet(`benefit benefits perks allowance allowances medical insurance`)
	noteAsk    = wordSet(`note notes discussed discuss called said spoke meeting meetings talked wrote`)
	payAsk     = wordSet(`salary salaries pay paid earning earns compensation package expected expecting expectation expectations expects asking budget ctc`)
	totalAsk   = wordSet(`candidate candidates contact contacts client clients company companies prospect prospects job jobs`)
	totalPlain = wordSet(`how many do does we you have has got are is there in on the our us all total altogether overall of and hyplug ats system database now right currently today so far open active hi hey bola please tell me know number what whats s`)
	herePoints = wordSet(`this they them their theirs here`)
)

func hasWord(said []string, of map[string]bool) bool {
	return slices.ContainsFunc(said, func(w string) bool { return of[w] })
}

// asksTotals is whether a question asks how much HyPlug holds in all, and
// nothing narrower: "how many finance candidates" is a search.
func asksTotals(said []string) bool {
	return containsWords(said, []string{"how", "many"}) && hasWord(said, totalAsk) &&
		!slices.ContainsFunc(said, func(w string) bool { return !totalAsk[w] && !totalPlain[w] })
}

// enqueue has the question answered: by the AI at once, told what it can
// look up, or first by HyPlug's own look at what is plainly asked for.
func (s *Service) enqueue(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, c chat, facts *clientFacts, job api.AssistantAskJob) error {
	if q.SubjectType == SubjectChat && s.deps.Door != nil && s.deps.Askers != nil && q.Editing == "" && !AsksToExport(asked(q)) { // beside the CV editor the CV is all there is; Bola never exports
		who, isUser, err := s.deps.Askers.PrincipalFor(ctx, tx, p.UserID) // as the look-up will read: an API key is nobody, and looks up nothing
		if err != nil {
			return err
		}
		if list := LookUpSection(who, time.Now(), s.deps.Zone); isUser && list != nil {
			left := lookUpsForAI
			job.Sections = append(job.Sections, toAPISections([]Section{*list})...)
			job.LookUps = &left
			lines, err := s.firstLook(ctx, tx, p, q, c, facts)
			if err != nil {
				return err
			}
			if len(lines) > 0 {
				left++
				job.Ai = nil // given when the AI is asked
				_, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindAssistantLookUp, api.AssistantLookUpJob{Ask: job, Lines: lines})
				return err
			}
		}
	}
	_, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindAssistantAsk, job)
	return err
}

// firstLook are the look-ups a question plainly asks for (none: the AI is
// asked at once): of the clients it names, or the one whose page is open, of
// the candidates it is about, or how much HyPlug holds in all.
func (s *Service) firstLook(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, c chat, facts *clientFacts) ([]string, error) {
	said := askWords(asked(q))
	if len(said) == 0 || len(said) > clientAskWords {
		return nil, nil
	}
	var lines []string
	add := func(name, rest string) {
		for i := range lookUps {
			if k := &lookUps[i]; k.name == name && k.allowed(p) {
				if rest != "" {
					name += " | " + rest
				}
				lines = append(lines, name)
				return
			}
		}
	}
	ask := AskOfClient(said, nil)
	if facts != nil {
		ask = facts.ask
	}
	if ask.By != "" { // "what is the highest rate we signed so far?"
		add("rates", "by: "+ask.By)
	}
	clients, err := s.clientsMeant(ctx, tx, p, q, c, facts, said, ask.By != "" && !ask.Many)
	if err != nil {
		return nil, err
	}
	for _, id := range clients {
		of, before := "company: "+id, len(lines)
		if hasWord(said, contactAsk) || hasWord(said, whoAsk) && hasWord(said, roleAsk) {
			add("contacts", of)
		}
		if hasWord(said, feeAsk) || facts != nil && facts.ask.Terms {
			add("terms", of)
		}
		if hasWord(said, giveAsk) || facts != nil && facts.ask.Benefits {
			add("benefits", of)
		}
		if hasWord(said, noteAsk) {
			add("notes", of)
		}
		if len(lines) == before { // its jobs go with every question that names it
			add("client", of)
		}
	}
	if len(c.contacts) <= firstPeople { // "what is Mei Tan's number?", "what did we discuss with Mei Tan?"
		for _, id := range c.contacts {
			kind := "contact"
			if hasWord(said, noteAsk) {
				kind = "notes"
			}
			add(kind, "who: "+id)
		}
	}
	if len(c.about) <= firstPeople && hasWord(said, payAsk) { // "what does Dana Lim expect?", also when a contact has that name too
		for _, id := range c.about {
			add("candidate", "who: "+id)
		}
	}
	if len(lines) == 0 && asksTotals(said) {
		add("totals", "")
	}
	return lines[:min(len(lines), lookUpsAtOnce)], nil
}

// clientsMeant are the ids of the clients a question asks about: those whose
// terms or benefits it asks for, those it names (each when it is plain which
// one is meant), else the one whose own page, or whose contact's, is open
// when it points there ("who are their contacts?") or may (its highest rate,
// or that of them all) and no candidate is meant.
func (s *Service) clientsMeant(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, c chat, facts *clientFacts, said []string, may bool) ([]string, error) {
	var ids []string
	add := func(of NamedClient) {
		if !slices.Contains(ids, of.ID) && len(ids) < clientsAsked {
			ids = append(ids, of.ID)
		}
	}
	if facts != nil && len(facts.of) > 0 {
		for _, of := range facts.of {
			add(of)
		}
		return ids, nil
	}
	book := s.deps.Clientele
	if book == nil || !book.MayRead(p) {
		return nil, nil
	}
	question, found, err := begunIn(ctx, tx, book, asked(q))
	if err != nil {
		return nil, err
	}
	spans, _ := ClientsNamed(askWords(question), found)
	for _, span := range spans {
		if of := span.oneOf(ClientAsk{}); len(of) == 1 {
			add(of[0])
		}
	}
	points := may || hasWord(said, herePoints) || hasWord(said, contactAsk)
	if len(spans) > 0 || !points || len(c.about) > 0 || q.Screen == nil || q.Screen.Type != ScreenCompany && q.Screen.Type != ScreenContact {
		return ids, nil
	}
	on, ok, err := book.On(ctx, tx, p, *q.Screen)
	if err != nil || !ok {
		return ids, err
	}
	add(on)
	return ids, nil
}
