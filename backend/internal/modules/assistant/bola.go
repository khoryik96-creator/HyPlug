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
	// What the chat is about after this question (ids only), the record
	// dropped on Bola for it, and the question as the AI saw it (1.241.0).
	focus      Focus
	dropped    *string
	questionAI *string
	records    []RecordName          // the jobs and companies its sections name (Bola never exports, 1.241.0)
	lessons    []Lesson              // the agency's newest lessons, for the AI worker to rank by meaning (Bola learns, 1.244.0)
	offers     []api.AssistantAction // what HyPlug itself offers under the answer: whom to pitch the candidate to (1.283.0)
	about      []string              // the candidates it asks about: the one meant alone, when one is (1.301.0)
}

// chatSections gathers a chat question's sections: the earlier turns, then
// the page (Read page, from the companion) or else the recruiter's desk (in
// HyPlug); every candidate of the chat is a label, in the question and the
// earlier turns too.
func (s *Service) chatSections(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, facts *clientFacts) (chat, error) {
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
	focusRows, err := store.New(tx).ChatFocus(ctx, p.UserID) // every answer's, those hidden for their CV text too
	if err != nil {
		return chat{}, err
	}
	prev, fresh := LastFocus(focusRows, time.Now())
	question := deref(q.Question)
	exporting := AsksToExport(asked(q)) // Bola never exports: told where HyPlug's Export is, and no search
	var (
		desk Desk
		out  chat
		ref  Refer
		on   = q.Screen
	)
	out.labels = known
	if s.deps.Desk != nil {
		if q.Page == nil { // in HyPlug (a page sent is the companion's question about that page)
			if desk, err = s.deps.Desk.Desk(ctx, tx, p); err != nil {
				return chat{}, err
			}
			if ref, err = s.readFor(ctx, tx, p, q, known, prev, fresh, false, &desk, &out); err != nil {
				return chat{}, err
			}
			if on == nil {
				on = ref.Screen // "this job" after leaving the job read last
			}
			beside := q.Editing != "" // beside the CV editor (1.270.1) a CV's words ("project status", "called clients") ask for no jobs, contact or clients
			if !beside {
				if err := s.jobsFor(ctx, tx, p, q, &desk); err != nil {
					return chat{}, err
				}
				if err := s.pitchFor(ctx, tx, p, q, &desk); err != nil {
					return chat{}, err
				}
			}
			if err := s.screenFor(ctx, tx, p, on, &desk); err != nil {
				return chat{}, err
			}
			if desk.Screen != nil && q.Screen == nil {
				desk.Screen.Remembered = true // read last in this chat, not open now
			}
			// "Is Candidate 3 a fit for the Senior Auditor job?" is about them, not a search: only an outright one (find, source…) runs then.
			// "Match them to my open jobs" is never a search either (1.225.0), even when they could not be read;
			// nor is "find companies to pitch her to" (1.283.0).
			_, outright := AsksToFind(question)
			about := aboutThem(desk.Read, question) || AsksJobsFor(question)
			if s.deps.Finder != nil && !exporting && !beside && desk.PitchTo == nil && SearchesFor(question, len(q.HowTo) > 0) && (!about || outright) { // "how do I find candidates?" is explained, not run (1.242.0); "find the mistakes" beside the CV editor is no search either
				found, err := s.deps.Finder.Find(ctx, tx, p, question, ScreenJobID(desk.Screen))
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
			out.offers = pitchOffers(desk.PitchTo, out.labels)
			var clients ClientHistory
			if !beside {
				contact, err := s.contactFor(ctx, tx, p, question, desk.Read, out.labels)
				if err != nil {
					return chat{}, err
				}
				out.sections = append(out.sections, contact...)
			}
			if !beside && AsksCatchUp(question) || beside && asksEditingNotes.MatchString(asked(q)) { // "use my call notes" beside the editor
				if err := s.catchUpFor(ctx, tx, p, question, &desk, &out); err != nil {
					return chat{}, err
				}
			}
			if s.deps.Clients != nil && !beside {
				h, err := s.deps.Clients.Clients(ctx, tx, p, facts.withNames(question))
				if err != nil {
					return chat{}, err
				}
				clients = h
				out.sections = append(out.sections, ClientSections(h, facts.withNames(question), ScreenClient(desk.Screen), s.deps.Zone)...)
			}
			out.records = DeskRecords(desk, clients, facts.withNames(question), ScreenClient(desk.Screen))
		} else if s.deps.Reader != nil { // Owl with a page: a label typed, or "the one I dropped"
			if ref, err = s.readFor(ctx, tx, p, q, known, prev, fresh, true, &desk, &out); err != nil {
				return chat{}, err
			}
			out.labels = labelsFor(known, readIDs(desk.Read))
			out.sections = append(out.sections, readSections(desk.Read, out.labels)...)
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
	if name := facts.unknown(); facts != nil && LabelNames(name, desk, out.labels) == name { // more than HyPlug answers itself: the AI does, with the client's terms or benefits under its answer (a candidate's name is no unknown client's, and never told)
		out.sections = append(out.sections, facts.section())
		out.offers = append(out.offers, facts.offers()...) // every one: the AI is told they are shown
	}
	if exporting {
		out.sections = append(out.sections, ExportSection(p))
	}
	if q.Page == nil { // HyPlug's own chat: its What's new, when the question asks (1.235.0)
		out.sections = append(out.sections, WhatsNewSections(q.WhatsNew)...)
	}
	out.sections = append(out.sections, HowToSections(q.HowTo, roleOf(p))...) // Bola and Owl, beside a page too (1.242.0)
	out.names = desk.Names
	// The earlier turns as the AI may see them now: renumbered when the labels started again, not the page's person.
	person := PageIdentity(q.Page)
	out.sections = append(ChatSections(q.Page, RecentTurns(earlierTurns(rows, desk, out.labels, person))), out.sections...)
	if clean := CleanChat(q.Question, person); clean != nil {
		labelled := LabelNames(*clean, desk, out.labels)
		out.question = &labelled
		out.questionAI = clipPtr(labelled, 1200) // kept as the AI saw it: candidates as labels, never their names
	}
	out.focus = NextFocus(prev, fresh, q, desk.Read, on, desk.Screen, ref, q.Page != nil)
	out.about = desk.Read.about()
	out.dropped = droppedID(q)
	if out.lessons, err = lessonsFor(ctx, tx); err != nil { // this agency's only (tenant_isolation)
		return chat{}, err
	}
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

// peopleToAPI is who each label of an answer is.
func peopleToAPI(ids []string, names map[string]string) []api.AssistantPerson {
	out := make([]api.AssistantPerson, len(ids))
	for i, id := range ids {
		out[i] = api.AssistantPerson{Label: Labels(ids).at(i), CandidateId: id, Name: nullable.NewNullNullable[string]()}
		if n := names[id]; n != "" {
			out[i].Name = nullable.NewNullableWithValue(n)
		}
	}
	return out
}

// readFor reads the candidates the question is about (1.220.0) onto the desk:
// those it names, and those it points at by what the chat remembers (Resolve,
// 1.241.0); their names to take out of what was typed, and whether a CV
// reached the AI. With Owl's page, labels and "the one I dropped" only.
func (s *Service) readFor(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, known Labels, prev Focus, fresh, page bool, desk *Desk, out *chat) (Refer, error) {
	question := deref(q.Question)
	ref := Resolve(question, prev, fresh, q, page)
	if s.deps.Reader == nil {
		return ref, nil
	}
	ask := ReadAsk{Question: question, Labelled: LabelledIn(question, known), Referred: ref.IDs, ReferredUnlessNamed: ref.Weak,
		Document: ref.Document, DocumentOf: ref.DocumentOf}
	if !page {
		ask.Names, ask.Called = NameRuns(question), CalledIn(question)
		if ask.Near = []string{q.OnPage}; fresh {
			ask.Near = append(ask.Near, prev.Candidates...)
		}
	}
	if ref.OnPage { // "how many jobs are open?" on their page is not about them
		ask.OnPage = q.OnPage
		if ask.Document == "" && q.Document != "" {
			ask.Document, ask.DocumentOf = q.Document, q.OnPage
		}
		ask.Editing = q.Editing
	}
	r, err := s.deps.Reader.Read(ctx, tx, p, ask)
	if err != nil || len(r.People) == 0 {
		return ref, err
	}
	if ref.record && r.Named { // "what is Arif Rahman's notice period and when can he start?": he is Arif, not the contact
		ref.record = false
		if q.Screen == nil {
			ref.Screen = nil
		}
	}
	withRefs(&r, ref)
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
	return ref, nil
}

// jobsFor reads the jobs to match a candidate against (1.225.0), when the
// question asks which jobs suit them: the one it means, else the only one
// read.
func (s *Service) jobsFor(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, desk *Desk) error {
	id := jobsCandidate(desk.Read)
	if s.deps.JobsFor == nil || id == "" || !AsksJobsFor(deref(q.Question)) {
		return nil
	}
	jf, err := s.deps.JobsFor.JobsFor(ctx, tx, p, id)
	if err != nil {
		return err
	}
	jf.CandidateID = id
	jf = jf.withNamed(desk.Read.Job) // "match her to the Senior Auditor job": that one is weighed too
	desk.JobsFor = &jf
	return nil
}

// jobsCandidate is who "which of my jobs suit him?" is about: the one meant
// ("him", with a remembered one read too), else the one dropped, else the
// only one read.
func jobsCandidate(r *Read) string {
	switch {
	case r == nil:
		return ""
	case r.Meant != "":
		return r.Meant
	case r.Dropped != "":
		return r.Dropped
	case len(r.People) == 1:
		return r.People[0].Candidate.ID
	}
	return ""
}

// screenFor reads the job, company or contact open on the recruiter's
// screen (1.224.0), or the one the chat read last (1.241.0), onto the desk,
// with its candidates' names to take out.
func (s *Service) screenFor(ctx context.Context, tx pgx.Tx, p authz.Principal, asked *Screen, desk *Desk) error {
	if s.deps.Screen == nil || asked == nil {
		return nil
	}
	on, err := s.deps.Screen.Screen(ctx, tx, p, *asked)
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
// fit for the auditor job?"), or at the ones the chat is about ("which one
// fits the auditor job?"); "who fits the auditor job?" asked on someone's
// page is a search, and so is one only its topic ties to someone ("is there a
// good fit for the auditor job?" on Dana's page, or just after asking about
// her).
func aboutThem(r *Read, question string) bool {
	if r == nil {
		return false
	}
	pointed := AboutThisOne(question)
	return r.Named || r.OnPage != "" && pointed || r.Meant != "" && (!r.MeantWeak || pointed) || r.Dropped != "" || len(r.Plural) > 0
}
