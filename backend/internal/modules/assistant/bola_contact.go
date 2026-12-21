package assistant

// Bola says when you last called a candidate (1.241.0): "when did we last
// call him?" about the one candidate the question means gets their contact of
// the last 90 days from what Catch me up reads, as dates, kinds and outcomes
// only: never what a note says, a task's title, a name or an amount.

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

var asksContact = regexp.MustCompile(`(?i)\b(call(ed|s)?|rang|phoned?|spoke|spoken|speak|talked|contact(ed)?|reach(ed)?|email(ed)?|whatsapp(ed)?|messaged|last heard|followed? up|hubungi|telefon)\b`)

// AsksContact reports a question about calls or contact with someone.
func AsksContact(question string) bool { return asksContact.MatchString(question) }

// contactMoves is how many stage moves the contact section gives.
const contactMoves = 3

// contactFor is the contact section of the one candidate the question is
// about (the one it means, else the only one read), when it asks about
// calls or contact; none otherwise.
func (s *Service) contactFor(ctx context.Context, tx pgx.Tx, p authz.Principal, question string, r *Read, labels Labels) ([]Section, error) {
	if s.deps.History == nil || r == nil || !AsksContact(question) {
		return []Section{}, nil
	}
	id := jobsCandidate(r) // the one meant, else the one dropped, else the only one read
	if id == "" {
		return []Section{}, nil
	}
	now := time.Now()
	h, err := s.deps.History.CatchUp(ctx, tx, p, "candidate", id, now.AddDate(0, 0, -CatchUpDays))
	if err != nil {
		return nil, err
	}
	return []Section{ContactSection(labels.of(id), h, now, s.deps.Zone)}, nil
}

// ContactSection is a candidate's contact of the last 90 days from
// structured fields only: calls (how many, the last one's day and how it
// ended), the last WhatsApp, the newest note's kind, stage moves and the
// next interview. A kind the recruiter may not see says so, never "none".
func ContactSection(label string, h History, now time.Time, zone *time.Location) Section {
	day := func(t time.Time) string { return t.In(zoneOr(zone)).Format("Mon 2 Jan 2006") }
	h = Capped(h)
	var b strings.Builder
	if h.NotRead.Notes {
		b.WriteString("Calls and notes: " + catchUpNotRead + "\n")
	} else {
		var calls []HistoryNote
		var whatsapp *HistoryNote
		for i, n := range h.Notes {
			if IsCall(n.Kind) {
				calls = append(calls, n)
			}
			if n.Kind == "whatsapp" && whatsapp == nil {
				whatsapp = &h.Notes[i]
			}
		}
		switch len(calls) {
		case 0:
			b.WriteString("Calls: none recorded.\n")
		default:
			c := calls[0]
			fmt.Fprintf(&b, "Calls: %d; the last one, %s, on %s", len(calls), strings.ToLower(noteWords[c.Kind]), day(c.At))
			if o := outcomeWords[c.Outcome]; o != "" {
				b.WriteString(": " + o)
			}
			b.WriteString(".\n")
		}
		if whatsapp != nil {
			fmt.Fprintf(&b, "Last WhatsApp messages noted: %s.\n", day(whatsapp.At))
		}
		if len(h.Notes) > 0 {
			fmt.Fprintf(&b, "Newest note: %s, %s.\n", orKind(noteWords[h.Notes[0].Kind]), day(h.Notes[0].At))
		} else {
			b.WriteString("No notes.\n")
		}
	}
	if h.NotRead.Moves {
		b.WriteString("Stage moves: " + catchUpNotRead + "\n")
	} else {
		plain := PlainCatchUp(h, now.AddDate(0, 0, -CatchUpDays), now, zone)
		for _, m := range plain.Moves[:min(len(plain.Moves), contactMoves)] {
			fmt.Fprintf(&b, "Stage: %s for %s at %s, %s.\n", stageWords[m.To], clip(strings.TrimSpace(m.JobTitle), 120), orUnknown(clip(strings.TrimSpace(m.CompanyName), 120)), day(m.At))
		}
	}
	if h.NotRead.Interviews {
		b.WriteString("Interviews: " + catchUpNotRead + "\n")
	} else if iv := PlainCatchUp(h, now.AddDate(0, 0, -CatchUpDays), now, zone).NextInterview; iv != nil {
		fmt.Fprintf(&b, "Next interview: %s, for %s.\n", day(iv.StartsAt), clip(strings.TrimSpace(iv.JobTitle), 120))
	}
	return Section{Title: "Contact with " + label + " (last 90 days)", Text: strings.TrimSpace(b.String())}
}

func orKind(s string) string {
	if s == "" {
		return "Note"
	}
	return s
}
