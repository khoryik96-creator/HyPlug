package assistant

// Bola catches you up (1.268.0, in place of the AI assistant tab): "catch me
// up", "what's the latest?" or "what did the client say?" about the
// candidate the question means, else the job open on screen, gets what Catch
// me up reads of the last 90 days: notes and calls (never a sensitive one),
// stage moves, interviews with their feedback, the client's answers and the
// recruiter's open tasks, only those they may see, each dated. Candidates are
// the chat's labels, and numbers, contact details and money are taken out.

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// CatchUpTitle heads a record's history in the chat. The AI worker knows a
// catch-up by it (CHAT_TITLE in assistant_catch_up.py).
const CatchUpTitle = "Catching the recruiter up"

var (
	asksCatchUp = regexp.MustCompile(`(?i)\bcatch(ing)?[\s-]+((me|us)\s+)?up\b|\bup to speed\b|\b(the\s+)?latest\s+(on|about|with|for|news)\b|\bwhat'?s\s+the\s+latest\b|` +
		`\b(any|give me an|quick)\s+(news|updates?)\b|\bupdate\s+me\b|\bwhere\s+are\s+we\b|\bwhere\s+(do|does|did|are|is)\b.{1,60}\b(stand|standing|leave off|left off)\b|` +
		`\bwhat('?s|\s+has|\s+is|\s+have)?\s+(been\s+)?happen(ed|ing)\b|\b(waiting|wait)\s+(on|for)\b|\b(next|following)\s+steps?\b|\bdo\s+next\b|` +
		`\b(call|interview|screening|meeting|our|my|the|his|her|their|last|latest)\s+notes?\b|\bfeedback\b|\bwhat\s+did\b.{1,60}\b(say|said|tell|think|mention|want)\b|` +
		`\b(status|history|progress|perkembangan)\b`)
	// deskWide are words for the recruiter's own work, not one record's.
	deskWide = regexp.MustCompile(`(?i)\b(my\s+(jobs?|day|week|tasks?|candidates|clients?|desk|pipeline|targets?|leads?)|today|this\s+week|everything|everyone|all\s+(my|the|of)|hyplug|bola|in\s+the\s+app)\b`)
)

// AsksCatchUp reports a question about what has happened with a record.
func AsksCatchUp(question string) bool { return asksCatchUp.MatchString(question) }

// catchUpOnPage reports one that, with no one named, is about the candidate
// open on screen ("catch me up"), not the recruiter's day.
func catchUpOnPage(question string) bool {
	return AsksCatchUp(question) && !deskWide.MatchString(question) && !forOthers.MatchString(question)
}

// catchUpFor adds the history of the one candidate the question is about,
// else of the job open on screen, for one that asks what has happened with them;
// a job's candidates get the chat's labels.
func (s *Service) catchUpFor(ctx context.Context, tx pgx.Tx, p authz.Principal, question string, desk *Desk, out *chat) error {
	if s.deps.History == nil {
		return nil
	}
	kind, id := "candidate", jobsCandidate(desk.Read)
	if id == "" {
		kind, id = "job", ScreenJobID(desk.Screen)
	}
	if id == "" || kind == "job" && deskWide.MatchString(question) {
		return nil
	}
	now := time.Now()
	h, err := s.deps.History.CatchUp(ctx, tx, p, kind, id, now.AddDate(0, 0, -CatchUpDays))
	if err != nil {
		return err
	}
	h = Capped(h)
	if desk.Names == nil {
		desk.Names = map[string]string{}
	}
	var people []string
	for _, person := range historyPeople(h) {
		if desk.Names[person.ID] == "" {
			desk.Names[person.ID] = person.Name
		}
		people = append(people, person.ID)
	}
	if err := s.meetIn(ctx, tx, p, desk, h.written()...); err != nil {
		return err
	}
	for _, id := range append(people, desk.Named...) {
		if len(out.labels) < deskPeopleMax && !slices.Contains(out.labels, id) {
			out.labels = append(slices.Clone(out.labels), id)
		}
	}
	labels := out.labels
	about, who := "the job open on their screen", func(o OnJob) string { return labels.of(o.CandidateID) }
	if kind == "candidate" {
		about = labels.of(id)
		who = func(o OnJob) string { return fmt.Sprintf("%s for %s at %s", about, o.JobTitle, o.CompanyName) }
	} else if desk.Screen.Remembered {
		about = "the job this chat was about last"
	}
	out.sections = append(out.sections, Section{Title: CatchUpTitle, Text: fmt.Sprintf(
		"The last %d days of %s follow, each part dated; today is %s. Read: %s.", CatchUpDays, about, now.In(zoneOr(s.deps.Zone)).Format("2 Jan 2006"), ReadText(CountsOf(h)))})
	for _, part := range historySections(h, who, deskText(*desk, labels), now, s.deps.Zone) {
		out.sections = append(out.sections, Section{Title: "History of " + about + ": " + part.Title, Text: part.Text})
	}
	return nil
}

// written is what people wrote in a history, for the names in it.
func (h History) written() []string {
	var out []string
	for _, n := range h.Notes {
		out = append(out, n.Body)
	}
	for _, r := range h.Replies {
		out = append(out, r.Body)
	}
	for _, iv := range h.Interviews {
		out = append(out, iv.Title)
		for _, f := range iv.Feedback {
			out = append(out, deref(f.Comments))
		}
	}
	for _, a := range h.ClientAnswers {
		out = append(out, a.Comment)
	}
	for _, t := range h.Tasks {
		out = append(out, t.Title)
	}
	return out
}

// historyPeople are the candidates a history names, once each, in its order.
func historyPeople(h History) []Person {
	var out []Person
	add := func(id, name string) {
		if id != "" && strings.TrimSpace(name) != "" && !slices.ContainsFunc(out, func(p Person) bool { return p.ID == id }) {
			out = append(out, Person{ID: id, Name: name})
		}
	}
	for _, m := range h.Moves {
		add(m.CandidateID, m.CandidateName)
	}
	for _, iv := range h.Interviews {
		add(iv.CandidateID, iv.CandidateName)
	}
	for _, a := range h.ClientAnswers {
		add(a.CandidateID, a.CandidateName)
	}
	for _, p := range h.People {
		add(p.ID, p.Name)
	}
	return out
}
