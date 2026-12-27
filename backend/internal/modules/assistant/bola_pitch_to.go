package assistant

// Bola says whom a candidate can be pitched to (1.283.0): "who can I pitch
// Dana to?", "which clients need someone like her?". Go gathers the
// companies with an open ad the candidate fits (Deps.PitchTo), clients
// first; the AI says which and why, the candidate only as their label; and
// HyPlug itself, never the AI, offers each company under the answer: its
// button opens the lead with the email drafted. Nothing is sent from here.

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// PitchTo is what Bola read to say whom one candidate can be pitched to.
type PitchTo struct {
	CandidateID string        // "": no one candidate is meant, so nothing was read
	Off         string        // why they are pitched to nobody, in words ("": they can be)
	Hiring      []HiringNow   // the companies with an open ad they fit, clients first
	Pitched     []PitchedThen // whom they were pitched to lately: not again
	Reading     int           // open ads still being read: more companies may turn up in a moment
	Unread      bool          // the candidate could not be compared with the ads yet
}

// HiringNow is a company's open ad that the candidate fits (the lead's id is
// never shown to the AI).
type HiringNow struct {
	LeadID, Title, Company, Place, Ad string
	Client                            bool
	PostedDays                        *int // nil: the ad does not say
}

// PitchedThen is a company they were pitched to, for which ad and when.
type PitchedThen struct {
	Title, Company string
	At             time.Time
}

const (
	pitchCompanies = 5   // companies given, and offered under the answer
	pitchAd        = 500 // characters of each ad
)

const (
	hiringSide = `(clients?|compan(y|ies)|employers?|firms?)`
	someLike   = `(someone|somebody|anyone|people|person|candidates?|profiles?|talent)\s+like`
	pitchEnds  = `\s*([?.!,]|$|(now|today|tomorrow|this|right|next|first|else|please|pls|then|in|for|and|if)\b)`
)

var (
	// pitchToRe are the words that ask which companies a candidate could be
	// pitched to, never which candidates a company could be pitched ("who can
	// I pitch to Northwind?").
	pitchToRe = regexp.MustCompile(`(?i)` + strings.Join([]string{
		`\b(who|whom|where|which|what|any|anyone|anybody)\b.*\bpitch(ed|ing)?\s+(\S.*?\s+)?to\b` + pitchEnds, // "who can I pitch Dana to?"
		`\bwhere\b.*\bpitch\b`, // "where can I pitch her?"
		`\bpitch(ing)?\s+\S.*?\s+to\s+((my|our|any|some|new|other|which|what|more|a|the|right|best)\s+)*(` + hiringSide + `|leads?|anyone|anybody|someone|somebody|who(ever)?)\b`, // "pitch her to clients who are hiring"
		`\b(` + hiringSide + `|leads?)\b.*\bto\s+pitch\b`, // "find companies to pitch Dana to"
		// "who is hiring someone like her?", "which clients need somebody like Dana?"
		`\b(who|((which|what|any|do|does|is|are)\s+)((of|there|any|my|our|the|other|new)\s+)*(` + hiringSide + `|anyone|anybody)|anyone|anybody)\b.*\b(hiring|hires?|recruiting|looking|needs?|wants?)\b.*\b` + someLike + `\b`,
		`\b(any|which|what|my|our|open|new)\s+(\w+\s+)?leads\b.*\b(for|suits?|fits?|match(es)?)\b`,                                // "any leads for her?"
		`\b(who|whom|which|what)\b.*\b(can|could|should|would|might)\b.*\bsend\b.*\b(cv|resume|profile)\s+to\b` + `\s*([?.!,]|$)`, // "who should I send her CV to?"
	}, "|"))
	pitchSaid = regexp.MustCompile(`(?i)\bpitch(ed|ing)?\b`)
	// calledRe is whom such a question names, often by a first name alone:
	// what stands where the candidate does ("pitch Dana to", "like Dana?").
	calledRe = regexp.MustCompile(`(?i)\bpitch(?:ed|ing)?\s+` + calledName + `\s+to\b|\blike\s+` + calledName + `\s*(?:[?.!,;:]|$)|\bleads\s+(?:\w+\s+)?for\s+` + calledName + `\s*(?:[?.!,;:]|$)|\bpitch\s+` + calledName + `\s*(?:[?.!,;:]|$)|\bsend\s+` + calledName + `\s+to\b`)
)

const calledName = `(?:(?:our|my|the)\s+)?(?:candidate\s+)?([\p{L}\p{M}][\p{L}\p{M}'’.\-/ ]{0,60}?)(?:['’]s)?(?:\s+(?:cv|resume|profile))?`

// notNames are words that stand for someone, or for no one: never a name.
var notNames = []string{"he", "she", "him", "her", "his", "hers", "them", "they", "their", "it", "me", "us", "you", "dia", "beliau", "calon", "ini", "this", "that", "these", "those", "both", "to",
	"candidate", "candidates", "person", "people", "profile", "profiles", "cv", "resume", "someone", "somebody", "anyone", "anybody", "one", "guy", "lady", "who", "all", "any"}

// AsksPitchTo reports a question asking which companies a candidate can be
// pitched to ("who can I pitch Dana to?", "who needs someone like her?").
func AsksPitchTo(question string) bool { return pitchToRe.MatchString(question) }

// CalledIn is the name such a question calls its candidate by, as it may be
// kept: as written, maybe a first name alone ("Dana" of "who can I pitch Dana
// to?"), then with its surname moved. Nil: it names no one ("her", "this
// candidate").
func CalledIn(question string) []string {
	if !AsksPitchTo(question) {
		return nil
	}
	for _, m := range calledRe.FindAllStringSubmatch(question, -1) {
		for _, name := range m[1:] {
			ws := strings.Fields(name)
			if len(ws) == 0 || len(ws) > nameRunMax || slices.ContainsFunc(ws, func(w string) bool { return slices.Contains(notNames, strings.ToLower(w)) }) {
				continue
			}
			return surnameMoved(ws)
		}
	}
	return nil
}

// pitchCandidate is who a question asks to pitch: the one it calls by name
// ("": none of that name, or more than one), else the one it means.
func pitchCandidate(r *Read, question string) string {
	if CalledIn(question) == nil {
		return jobsCandidate(r)
	}
	if r == nil {
		return ""
	}
	return r.Called
}

// pitchFor reads whom a candidate can be pitched to, when the question asks.
// No one candidate known: the AI is told to ask who, unless the question asks
// how to pitch (the Help sent with it explains).
func (s *Service) pitchFor(ctx context.Context, tx pgx.Tx, p authz.Principal, q Question, desk *Desk) error {
	question := deref(q.Question)
	if s.deps.PitchTo == nil || !AsksPitchTo(question) {
		return nil
	}
	id := pitchCandidate(desk.Read, question)
	if id == "" {
		if pitchSaid.MatchString(question) && (len(q.HowTo) == 0 || !ExplainsHow(question)) {
			desk.PitchTo = &PitchTo{}
		}
		return nil
	}
	pt, err := s.deps.PitchTo.PitchTo(ctx, tx, p, id)
	pt.CandidateID, pt.Hiring = id, pt.Hiring[:min(len(pt.Hiring), pitchCompanies)]
	desk.PitchTo = &pt
	return err
}

// pitchToSection is what the AI sees of whom to pitch the candidate to (nil: not asked).
func pitchToSection(pt *PitchTo, labels Labels, day func(time.Time) string) []Section {
	if pt == nil {
		return nil
	}
	if pt.CandidateID == "" {
		return []Section{{Title: "Companies to pitch a candidate to",
			Text: "Not read: HyPlug could not tell which one candidate is meant. Ask the recruiter which one (of those read, if any), or for their whole name; name no companies."}}
	}
	label := labels.of(pt.CandidateID)
	title := "Companies hiring someone like " + label
	var b strings.Builder
	switch {
	case pt.Off != "":
		fmt.Fprintf(&b, "None: %s. Say so; name no companies to pitch them to.\n", pt.Off)
	case pt.Unread:
		fmt.Fprintf(&b, "Not known yet: HyPlug has not compared %s with the open ads in the agency's Leads yet. Say so, and to ask again in a few minutes; name no companies to pitch them to.\n", label)
	case len(pt.Hiring) == 0 && pt.Reading > 0:
		fmt.Fprintf(&b, "None so far: HyPlug is still reading %s in the agency's Leads. Say so, and to ask again in a minute; name no companies to pitch them to.\n", openAds(pt.Reading))
	case len(pt.Hiring) == 0:
		fmt.Fprintf(&b, "None now: no open ad in the agency's Leads fits %s well that they could be pitched for. Say so; name no companies to pitch them to.\n", label)
	default:
		fmt.Fprintf(&b, "Companies with an open ad that %s fits, from the agency's Leads (clients first, at most %d):\n", label, pitchCompanies)
	}
	if pt.Off == "" {
		for i, h := range pt.Hiring {
			fmt.Fprintf(&b, "%d. %s: %s", i+1, orUnknown(jobWords(h.Company)), jobWords(h.Title))
			if known := hiringWords(h, "a client of the agency"); known != "" {
				b.WriteString(" (" + jobWords(known) + ")")
			}
			b.WriteString("\n")
			if ad := jobWords(h.Ad); ad != "" {
				b.WriteString("   The ad: " + clip(ad, pitchAd) + "\n")
			}
		}
	}
	if len(pt.Hiring) > 0 && pt.Reading > 0 {
		fmt.Fprintf(&b, "HyPlug is still reading %s more: other companies may turn up in a minute.\n", openAds(pt.Reading))
	}
	if len(pt.Pitched) > 0 {
		b.WriteString("Pitched already in the last 90 days (do not suggest these companies again):\n")
		for _, d := range pt.Pitched {
			fmt.Fprintf(&b, "- %s, for its %s ad, on %s\n", orUnknown(jobWords(d.Company)), jobWords(d.Title), day(d.At))
		}
	}
	return []Section{{Title: title, Text: strings.TrimSpace(b.String())}}
}

func openAds(n int) string {
	if n == 1 {
		return "1 open ad"
	}
	return fmt.Sprintf("%d open ads", n)
}

// hiringWords is what is known of an ad beside its title: where, whose, since when.
func hiringWords(h HiringNow, client string) string {
	var out []string
	if p := strings.TrimSpace(h.Place); p != "" {
		out = append(out, p)
	}
	if h.Client {
		out = append(out, client)
	}
	if d := h.PostedDays; d != nil {
		switch *d {
		case 0:
			out = append(out, "posted today")
		case 1:
			out = append(out, "posted yesterday")
		default:
			out = append(out, fmt.Sprintf("posted %d days ago", *d))
		}
	}
	return strings.Join(out, " · ")
}

// pitchOffers are the companies as Bola offers them under its answer: each
// button opens the lead with the email to it drafted (the web).
func pitchOffers(pt *PitchTo, labels Labels) []api.AssistantAction {
	out := []api.AssistantAction{}
	if pt == nil || pt.Off != "" || pt.CandidateID == "" || !slices.Contains(labels, pt.CandidateID) {
		return out
	}
	for _, h := range pt.Hiring {
		out = append(out, api.AssistantAction{Kind: api.AssistantActionKindPitch, Label: labels.of(pt.CandidateID), CandidateId: pt.CandidateID,
			Text: clipRunes(hiringWords(h, "your client"), maxActionText), Job: ptr(clipRunes(h.Title, maxJob)), Company: ptr(clipRunes(h.Company, maxJob)), LeadId: ptr(h.LeadID)})
	}
	return out
}
