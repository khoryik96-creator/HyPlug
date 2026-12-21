package assistant

// Bola reads HyPlug (1.215.0): the chat's question with the recruiter's own
// work beside it, in the caller's transaction, and what the agency did for
// each client (1.216.0). See bola_desk.go and bola_clients.go for what the AI
// sees of them.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// chat is what one chat question sends: the sections, the question as the
// AI may see it, the chat's labels after it and the names behind them (for
// the reader only).
type chat struct {
	sections []Section
	question *string
	labels   Labels
	names    map[string]string
	usedCV   bool // candidates found for a job: what their CVs say reached the AI (the answer needs documents:read)
}

// chatSections gathers a chat question's sections: the earlier turns, then
// the page (Read page, from the companion) or else the recruiter's desk (in
// HyPlug); every candidate of the chat is a label, in the question and the
// earlier turns too.
func (s *Service) chatSections(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question) (chat, error) {
	rows, err := store.New(tx).ListAnswers(ctx, store.ListAnswersParams{SubjectType: SubjectChat, SubjectID: p.UserID})
	if err != nil {
		return chat{}, err
	}
	var known Labels
	for _, r := range rows { // newest first: the newest labels hold the earlier ones
		if len(r.People) > 0 {
			known = r.People
			break
		}
	}
	var (
		desk Desk
		out  chat
	)
	out.labels = known
	if s.deps.Desk != nil {
		if q.Page == nil { // in HyPlug (a page sent is the companion's question about that page)
			if desk, err = s.deps.Desk.Desk(ctx, tx, p); err != nil {
				return chat{}, err
			}
			if err := s.readFor(ctx, tx, p, q, known, &desk, &out); err != nil {
				return chat{}, err
			}
			if err := s.jobsFor(ctx, tx, p, q, &desk); err != nil {
				return chat{}, err
			}
			if err := s.screenFor(ctx, tx, p, q, &desk); err != nil {
				return chat{}, err
			}
			// "Is Candidate 3 a fit for the Senior Auditor job?" is about them, not a search: only an outright one (find, source…) runs then.
			// "Match them to my open jobs" is never a search either (1.225.0), even when they could not be read.
			_, outright := AsksToFind(deref(q.Question))
			about := aboutThem(desk.Read, deref(q.Question)) || AsksJobsFor(deref(q.Question))
			if s.deps.Finder != nil && !ExplainsHow(deref(q.Question)) && (!about || outright) { // "how do I find candidates…" is explained, not run (1.242.0)
				found, err := s.deps.Finder.Find(ctx, tx, p, deref(q.Question), ScreenJobID(desk.Screen))
				if err != nil {
					return chat{}, err
				}
				if found.Asked {
					desk.Found = &found
					out.usedCV = out.usedCV || len(found.Candidates) > 0
					if desk.Names == nil {
						desk.Names = map[string]string{}
					}
					for id, n := range found.Names {
						desk.Names[id] = n
					}
				}
			}
			out.sections, out.labels = DeskSections(desk, known, time.Now(), s.deps.Zone)
			if Restarted(known, out.labels) { // the earlier answers' "Candidate 3" is someone else now
				rows = nil
			}
			if s.deps.Clients != nil {
				h, err := s.deps.Clients.Clients(ctx, tx, p, deref(q.Question))
				if err != nil {
					return chat{}, err
				}
				out.sections = append(out.sections, ClientSections(h, deref(q.Question), ScreenClient(desk.Screen), s.deps.Zone)...)
			}
		}
		// The names of the chat's earlier candidates too, to take them out of what was typed.
		var missing []string
		for _, id := range out.labels {
			if _, ok := desk.Names[id]; !ok {
				missing = append(missing, id)
			}
		}
		if len(missing) > 0 {
			more, err := s.deps.Desk.Names(ctx, tx, missing)
			if err != nil {
				return chat{}, err
			}
			if desk.Names == nil {
				desk.Names = map[string]string{}
			}
			for id, n := range more {
				desk.Names[id] = n
			}
		}
	}
	if q.Page == nil { // HyPlug's own chat: its What's new, when the question asks (1.235.0)
		out.sections = append(out.sections, WhatsNewSections(q.WhatsNew)...)
	}
	out.sections = append(out.sections, HowToSections(q.HowTo, roleOf(p))...) // Bola and Owl, beside a page too (1.242.0)
	out.names = desk.Names
	// The earlier turns as the question is: the page's person and the candidates out of them (they were kept as typed).
	person := PageIdentity(q.Page)
	label := func(s *string) *string {
		if s == nil {
			return nil
		}
		v := LabelNames(*s, desk, out.labels)
		return &v
	}
	earlier := make([]Turn, len(rows))
	for i, r := range rows {
		earlier[i] = Turn{Question: deref(label(CleanChat(r.Question, person))), Answer: redact.ScrubWith(deref(r.Answer), person, "the person")}
	}
	out.sections = append(ChatSections(q.Page, RecentTurns(earlier)), out.sections...)
	out.question = label(CleanChat(q.Question, person))
	return out, nil
}

// chatNames are the names behind the labels of the given answers, as the
// user may see them now (a candidate they may not see, or one removed, is
// left out: shown as "a candidate").
func (s *Service) chatNames(ctx context.Context, tx pgx.Tx, rows []store.AssistantAnswer) (map[string]string, error) {
	var ids []string
	seen := map[string]bool{}
	for _, r := range rows {
		for _, id := range r.People {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	if len(ids) == 0 || s.deps.Desk == nil {
		return map[string]string{}, nil
	}
	return s.deps.Desk.Names(ctx, tx, ids)
}

// peopleToAPI is who each label of an answer is.
func peopleToAPI(ids []string, names map[string]string) []api.AssistantPerson {
	out := make([]api.AssistantPerson, len(ids))
	for i, id := range ids {
		out[i] = api.AssistantPerson{Label: labelAt(i), CandidateId: id, Name: nullable.NewNullNullable[string]()}
		if n := names[id]; n != "" {
			out[i].Name = nullable.NewNullableWithValue(n)
		}
	}
	return out
}

// readFor reads the candidates the question is about (1.220.0) onto the desk:
// their names to take out of what was typed, and whether a CV reached the AI.
func (s *Service) readFor(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, known Labels, desk *Desk, out *chat) error {
	if s.deps.Reader == nil {
		return nil
	}
	question := deref(q.Question)
	ask := ReadAsk{Question: question, Names: NameRuns(question), Labelled: LabelledIn(question, known)}
	if OnPageAsked(question) { // "how many jobs are open?" on their page is not about them
		ask.OnPage, ask.Document = q.OnPage, q.Document
	}
	r, err := s.deps.Reader.Read(ctx, tx, p, ask)
	if err != nil || len(r.People) == 0 {
		return err
	}
	desk.Read = &r
	if desk.Names == nil {
		desk.Names = map[string]string{}
	}
	for id, n := range r.Names {
		desk.Names[id] = n
	}
	for _, person := range r.People {
		out.usedCV = out.usedCV || person.CVText != ""
	}
	return nil
}

// jobsFor reads the jobs to match the one candidate read against (1.225.0),
// when the question asks which jobs suit them.
func (s *Service) jobsFor(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, desk *Desk) error {
	if s.deps.JobsFor == nil || desk.Read == nil || len(desk.Read.People) != 1 || !AsksJobsFor(deref(q.Question)) {
		return nil
	}
	jf, err := s.deps.JobsFor.JobsFor(ctx, tx, p, desk.Read.People[0].Candidate.ID)
	if err != nil {
		return err
	}
	jf.CandidateID = desk.Read.People[0].Candidate.ID
	jf = jf.withNamed(desk.Read.Job) // "match her to the Senior Auditor job": that one is weighed too
	desk.JobsFor = &jf
	return nil
}

// screenFor reads the job, company or contact open on the recruiter's
// screen (1.224.0) onto the desk, with its candidates' names to take out.
func (s *Service) screenFor(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, desk *Desk) error {
	if s.deps.Screen == nil || q.Screen == nil {
		return nil
	}
	on, err := s.deps.Screen.Screen(ctx, tx, p, *q.Screen)
	if err != nil || on == nil {
		return err
	}
	desk.Screen = on
	if desk.Names == nil {
		desk.Names = map[string]string{}
	}
	for id, n := range on.Names {
		desk.Names[id] = n
	}
	return nil
}

// aboutThem reports a question about the candidates read, not a search for
// others: one naming them, or pointing at the one open on screen ("is she a
// fit for the auditor job?"); "who fits the auditor job?" asked on someone's
// page is a search.
func aboutThem(r *Read, question string) bool {
	return r != nil && (r.Named || r.OnPage != "" && AboutThisOne(question))
}
