package assistant

// Owl (1.162.0), the recruiter's own chat with the AI in the LinkedIn
// companion's side panel, brought over from Kano: as pure functions, what the
// AI sees of it. The page in front (Read page) without emails, links, phone
// numbers, money amounts or the page's person; the chat's earlier turns, so a
// follow-up question makes sense: the newest four as they were and four older
// ones in short, within a size limit (Bola remembers, 1.241.0).

import (
	"net/url"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// SubjectChat is Owl's subject type: the asker's own chat.
const SubjectChat = "chat"

// Page is the page the recruiter has in front (Read page).
type Page struct{ URL, Title, Text, Person string }

// Turn is one earlier question in the chat and its answer.
type Turn struct{ Question, Answer string }

// ChatKeptFor is how long an Owl chat message is kept (1.163.0): then it is
// deleted, question and answer, and before that it is no longer shown.
const ChatKeptFor = 30 * 24 * time.Hour

// Limits on what is sent, in characters, and how many earlier turns.
const (
	maxPageText   = 12000
	maxTurnAnswer = 1500 // an earlier answer, at most
	chatTurns     = 8    // earlier turns, at most
	fullTurns     = 4    // the newest of them, kept as they were (answers up to maxTurnAnswer)
	olderTurnText = 300  // the older ones' question and answer, each at most
	chatBudget    = 9000 // all the earlier turns together (the newest is always kept)
)

// PageIdentity is who the page is about, to take out of the page and the question.
func PageIdentity(p *Page) redact.Identity {
	if p == nil {
		return redact.Identity{}
	}
	return redact.IdentityOf(strings.TrimSpace(p.Person), "", "")
}

// pageAddress is where the page is, without who: the site and the first part
// of its path ("www.linkedin.com/in/…"), never a profile's or a search's own words.
func pageAddress(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return "unknown"
	}
	first, rest, _ := strings.Cut(strings.Trim(u.Path, "/"), "/")
	switch {
	case first == "":
		return u.Host
	case rest == "":
		return u.Host + "/" + first
	}
	return u.Host + "/" + first + "/…"
}

// PageSection is what the AI sees of the page in front.
func PageSection(p Page) Section {
	person := PageIdentity(&p)
	clean := func(s string) string { return redact.WithoutMoney(redact.ScrubWith(s, person, "the person")) }
	text := strings.TrimSpace(clip(clean(p.Text), maxPageText))
	title := strings.TrimSpace(clean(p.Title))
	head := "Address: " + pageAddress(p.URL)
	if title != "" {
		head += "\nTitle: " + title
	}
	return Section{Title: "The page the recruiter has open", Text: head + "\n\n" + orNone(text)}
}

// ChatSections is what the AI sees besides the question: the earlier turns,
// oldest first, then the page (when Read page sent it).
func ChatSections(page *Page, turns []Turn) []Section {
	var out []Section
	if len(turns) > 0 {
		var b strings.Builder
		for i, t := range turns {
			if i > 0 {
				b.WriteString("\n\n")
			}
			b.WriteString("Recruiter: " + t.Question + "\nYou: " + clip(t.Answer, maxTurnAnswer))
		}
		out = append(out, Section{Title: "Earlier in this chat", Text: b.String()})
	}
	if page != nil && strings.TrimSpace(page.Text) != "" {
		out = append(out, PageSection(*page))
	}
	return out
}

// RecentTurns is the chat's last answered turns, oldest first, from its
// answers newest first (as they are listed): up to chatTurns, the newest
// fullTurns as they were and the older ones clipped to olderTurnText, while
// they fit in chatBudget (the newest is always kept).
func RecentTurns(newestFirst []Turn) []Turn {
	var out []Turn
	used := 0
	for _, t := range newestFirst {
		if t.Question == "" || t.Answer == "" {
			continue
		}
		if len(out) >= fullTurns {
			t = Turn{Question: clip(t.Question, olderTurnText), Answer: clip(t.Answer, olderTurnText)}
		}
		size := len([]rune(t.Question)) + len([]rune(clip(t.Answer, maxTurnAnswer)))
		if len(out) > 0 && used+size > chatBudget {
			break
		}
		used += size
		out = append(out, t)
		if len(out) == chatTurns {
			break
		}
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out
}

// CleanChat is a chat question (or an earlier one) as the AI may see it:
// without contact details or the page's person ("the person"). The amounts
// and days typed in it are kept: what HyPlug holds beside them the AI may see
// too, by the recruiter's role (1.301.0).
func CleanChat(q *string, person redact.Identity) *string {
	if q == nil {
		return nil
	}
	return ptr(withoutPerson(*q, person))
}

func withoutPerson(text string, person redact.Identity) string {
	return keepDays(text, func(s string) string { return redact.ScrubWith(s, person, "the person") })
}

// checkChat: a chat question is a question; a page goes only with one; a
// drop (Bola) is a record of HyPlug, sent with a chat question about it.
func checkChat(q Question, errs *apperr.FieldErrors) {
	if q.SubjectType == SubjectChat && q.Kind != "question" {
		errs.Add("kind", "a chat is questions only (kind question)")
	}
	if q.SubjectType != SubjectChat && q.Page != nil {
		errs.Add("page", "only for a chat (subjectType chat)")
	}
	if q.SubjectType != SubjectChat && q.OnPage != "" {
		errs.Add("candidateId", "only for a chat (subjectType chat)")
	}
	if q.SubjectType != SubjectChat && len(q.HowTo) > 0 {
		errs.Add("howTo", "only for a chat (subjectType chat)")
	}
	if q.SubjectType != SubjectChat && q.Screen != nil {
		errs.Add("onScreen", "only for a chat (subjectType chat)")
	}
	switch {
	case !q.Dropped:
	case q.SubjectType != SubjectChat:
		errs.Add("dropped", "only for a chat (subjectType chat)")
	case q.Page != nil:
		errs.Add("dropped", "never with page: a record dropped on Bola, in HyPlug")
	case q.OnPage == "" && q.Screen == nil:
		errs.Add("dropped", "only with candidateId or onScreen: the record dropped")
	case q.OnPage != "" && !isKind(q.OnPage, "candidate"), q.OnPage == "" && !isKind(q.Screen.ID, q.Screen.Type):
		errs.Add("dropped", "the record dropped is not a HyPlug candidate, job, company or contact id") // kept as an id: never saved malformed
	}
	switch {
	case q.SubjectType != SubjectChat && q.Document != "":
		errs.Add("documentId", "only for a chat (subjectType chat)")
	case q.Document != "" && q.OnPage == "":
		errs.Add("documentId", "only with candidateId: a CV of that candidate")
	}
	switch {
	case q.Editing == "":
	case q.SubjectType != SubjectChat:
		errs.Add("editingCvId", "only for a chat (subjectType chat)")
	case q.OnPage == "":
		errs.Add("editingCvId", "only with candidateId: whose CV is open in the editor")
	case q.Page != nil || q.Dropped || q.Document != "":
		errs.Add("editingCvId", "never with page, dropped or documentId: the CV open in the editor is what is read")
	}
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
