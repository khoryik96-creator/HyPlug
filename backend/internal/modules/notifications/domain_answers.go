package notifications

// Clients' answers on the shortlist links the user sent (1.62.1): approved,
// rejected, or a question first, and an answer the client took back or
// changed ("Change my answer", 1.184.0). An approval or a rejection comes
// with a short message to tell the candidate (never one who withdrew
// consent), and says until when the client may still change it, so the
// candidate is not told of an answer that is about to change.

import (
	"strings"
	"time"
)

// The client's answers (shortlists module).
const (
	answerApproved = "approved"
	answerRejected = "rejected"
	answerQuestion = "question"
)

// answerChangeWindow is how long after answering the client can still
// change the answer (shortlists.ChangeWindow).
const answerChangeWindow = 30 * time.Minute

// ClientAnswer is a client's answer on a shortlist link the user sent.
type ClientAnswer struct {
	ID, ApplicationID, JobID string
	// Decision is approved, rejected or question; "" when the client took
	// it back since (and has not answered again).
	Decision string
	// ChangedFrom is the answer the client last took back ("" none).
	ChangedFrom string
	Comment     string // the client's (with a question, the question)
	// DoNotContact: the candidate withdrew consent, so they are not told.
	DoNotContact bool
	At           time.Time // the answer, or taking it back
}

// Tell is telling the candidate about the client's approval or rejection:
// a short message to start an email (Subject) or a WhatsApp from.
type Tell struct {
	CandidateID, CandidateName, ApplicationID, JobID string
	Subject, Message                                 string
}

// clientAnswerItems are the client's answers seen at now, times in loc.
func clientAnswerItems(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	for _, c := range in.ClientAnswers {
		a, ok := in.Apps[c.ApplicationID]
		if !ok {
			continue
		}
		it := Item{ID: KindClientAnswer + ":" + c.ID, Kind: KindClientAnswer, At: c.At, Title: answerTitle(c, a.CandidateName), Detail: jobText(a), Href: "#/jobs/" + c.JobID + "?tab=links"}
		if c.Decision == "" {
			it.Detail += " · Waiting for their new answer"
		} else if comment := strings.Join(strings.Fields(c.Comment), " "); comment != "" {
			it.Detail += ` · "` + clip(comment, 140) + `"`
		}
		if c.Decision == answerApproved || c.Decision == answerRejected {
			if until := c.At.Add(answerChangeWindow); now.Before(until) {
				it.Detail += " · The client can change it until " + until.In(loc).Format("3:04 PM")
			}
			if !c.DoNotContact {
				it.Tell = TellFor(c.Decision == answerApproved, a, c.ApplicationID, c.JobID)
			}
		}
		out = append(out, it)
	}
	return out
}

func answerTitle(c ClientAnswer, name string) string {
	if c.Decision == "" {
		was := map[string]string{answerApproved: "approval of ", answerRejected: "rejection of ", answerQuestion: "question about "}[c.ChangedFrom]
		return "Client took back their " + was + name
	}
	what := map[string]string{answerApproved: "approved ", answerRejected: "rejected ", answerQuestion: "has a question about "}[c.Decision]
	if c.ChangedFrom != "" {
		if c.Decision == answerQuestion {
			what = "a question about "
		}
		return "Client changed their answer: " + what + name
	}
	return "Client " + what + name
}

// TellFor is the message telling the candidate on application a that the
// client approved them (to meet them) or did not (kindly). The email adds
// the recruiter's signature.
func TellFor(approved bool, a Application, applicationID, jobID string) *Tell {
	first := "there"
	if f := strings.Fields(a.CandidateName); len(f) > 0 {
		first = f[0]
	}
	client := a.CompanyName
	if client == "" {
		client = "the client"
	}
	t := &Tell{CandidateID: a.CandidateID, CandidateName: a.CandidateName, ApplicationID: applicationID, JobID: jobID}
	if approved {
		t.Subject = "Good news about the " + a.JobTitle + " role"
		t.Message = "Hi " + first + ",\n\nGood news: " + client + " would like to meet you for the " + a.JobTitle + " role. " +
			"I will be in touch shortly to arrange the interview. Could you let me know the days and times that suit you?"
		return t
	}
	t.Subject = "An update on the " + a.JobTitle + " role"
	t.Message = "Hi " + first + ",\n\nThank you for your interest in the " + a.JobTitle + " role, and for your time. " +
		"The client has decided not to take your application further this time. I know this is not the news you hoped for. " +
		"I will keep you in mind for other roles that suit you."
	return t
}
