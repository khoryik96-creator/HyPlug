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

const (
	firstClients = 2 // clients HyPlug looks up by itself
	firstPeople  = 3 // and candidates
)

// Words that say what is asked of a client, a candidate, or HyPlug as a whole.
var (
	contactAsk = wordSet(`contact contacts people person persons who whom whose anyone anybody someone manager managers hr pic hod head heads director directors`)
	feeAsk     = wordSet(`rate rates fee fees percent percentage terms term guarantee guarantees billing billed bill invoice invoiced invoices revenue earn earned made commission charge charges`)
	giveAsk    = wordSet(`benefit benefits perks allowance allowances leave insurance medical bonus`)
	jobAsk     = wordSet(`job jobs role roles vacancy vacancies opening openings position positions hiring requisition requisitions`)
	noteAsk    = wordSet(`note notes discussed discuss call calls called said spoke meeting meetings talked wrote history`)
	payAsk     = wordSet(`salary salaries pay paid earning earns compensation package expected expecting expectation expectations expects asking budget current ctc offer notice`)
	totalAsk   = wordSet(`candidate candidates contact contacts client clients company companies prospect prospects job jobs`)
	herePoints = wordSet(`this they them their theirs here`)
)

func hasWord(said []string, of map[string]bool) bool {
	return slices.ContainsFunc(said, func(w string) bool { return of[w] })
}

// enqueue has the question answered: by the AI at once, told what it can
// look up, or first by HyPlug's own look at what is plainly asked for.
func (s *Service) enqueue(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, c chat, job api.AssistantAskJob) error {
	if q.SubjectType == SubjectChat && s.deps.Door != nil && s.deps.Askers != nil && q.Editing == "" && !AsksToExport(asked(q)) { // beside the CV editor the CV is all there is; Bola never exports
		if list := LookUpSection(p, time.Now(), s.deps.Zone); list != nil {
			left := lookUpsForAI
			job.Sections = append(job.Sections, toAPISections([]Section{*list})...)
			job.LookUps = &left
			lines, err := s.firstLook(ctx, tx, p, q, c)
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
func (s *Service) firstLook(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, c chat) ([]string, error) {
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
	clients, err := s.clientsMeant(ctx, tx, p, q, said)
	if err != nil {
		return nil, err
	}
	for _, id := range clients {
		of, before := "company: "+id, len(lines)
		for _, k := range []struct {
			look  string
			words map[string]bool
		}{{"contacts", contactAsk}, {"terms", feeAsk}, {"benefits", giveAsk}, {"jobs", jobAsk}, {"notes", noteAsk}} {
			if hasWord(said, k.words) {
				add(k.look, of)
			}
		}
		if len(lines) == before {
			add("client", of)
		}
	}
	if len(clients) == 0 {
		people := c.focus.Candidates
		switch {
		case len(people) > 0 && len(people) <= firstPeople && hasWord(said, payAsk):
			for _, id := range people {
				add("candidate", "who: "+id)
			}
		case containsWords(said, []string{"how", "many"}) && hasWord(said, totalAsk):
			add("totals", "")
		}
	}
	return lines[:min(len(lines), lookUpsAtOnce)], nil
}

// clientsMeant are the ids of the clients a question names, each when it is
// plain which one is meant, else of the one whose page is open when it points
// there ("who are their contacts?").
func (s *Service) clientsMeant(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, said []string) ([]string, error) {
	book := s.deps.Clientele
	if book == nil || !book.MayRead(p) {
		return nil, nil
	}
	question, found, err := begunIn(ctx, tx, book, asked(q))
	if err != nil {
		return nil, err
	}
	spans, _ := ClientsNamed(askWords(question), found)
	var ids []string
	for _, span := range spans {
		if of := span.oneOf(ClientAsk{}); len(of) == 1 && !slices.Contains(ids, of[0].ID) && len(ids) < firstClients {
			ids = append(ids, of[0].ID)
		}
	}
	if len(spans) > 0 || q.Screen == nil || !hasWord(said, herePoints) && !hasWord(said, contactAsk) {
		return ids, nil
	}
	on, ok, err := book.On(ctx, tx, p, *q.Screen)
	if err != nil || !ok {
		return ids, err
	}
	return append(ids, on.ID), nil
}
