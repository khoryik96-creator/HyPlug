package assistant

// Bola sees the page you are on (1.224.0): the job, company or contact whose
// page is open in HyPlug, read as the recruiter may see it, so "this job",
// "this client" or "this contact" means it. A job comes with its details and
// the candidates still in its running (each "Candidate n", never named); a
// company with its line of business and what it is about, and what the agency
// did for it written out job by job (bola_clients.go); a contact with their
// job title and their company, read as a company is. Never salary, fees,
// candidates' names, or a contact's name or contact details.

import (
	"fmt"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// What can be open on the recruiter's screen.
const (
	ScreenJob     = "job"
	ScreenCompany = "company"
	ScreenContact = "contact"
)

// OnScreen is what Bola read of the record open on the recruiter's screen.
type OnScreen struct {
	Type            string            // ScreenJob, ScreenCompany or ScreenContact
	Job             *Job              // the job open (a job), without its salary
	Apps            []DeskApp         // its candidates still in the running (a job)
	NoApps          bool              // the recruiter may not see its candidates
	CompanyID       string            // the company open, or the contact's
	Company         string            // its name
	Industry, About *string           // what it does (a company, or the contact's)
	ContactID       string            // the contact open: a label to the AI, "Contact n" (1.301.0)
	Title           *string           // the contact's job title
	NotRead         bool              // the recruiter may not see it: nothing is known of it
	Remembered      bool              // not open now: the record this chat read last (1.241.0)
	Names           map[string]string // candidates' and the contact's names by id: only to take them out
}

// Limits on what Bola reads of the record on screen.
const (
	screenApps  = 40   // candidates of the job written out
	screenAbout = 2000 // characters of what a company is about
)

// ScreenTitle heads what the AI sees of the record open on screen, and
// RememberedTitle of the one this chat read last, when none is open.
const (
	ScreenTitle     = "Open on the recruiter's screen now"
	RememberedTitle = "What this chat was about last (not open on the recruiter's screen now)"
)

// screenIDs are the people the record on screen writes out.
func screenIDs(s *OnScreen) []string {
	if s == nil {
		return nil
	}
	if s.ContactID != "" {
		return []string{s.ContactID}
	}
	apps := s.Apps[:min(len(s.Apps), screenApps)]
	out := make([]string, len(apps))
	for i, a := range apps {
		out[i] = a.CandidateID
	}
	return out
}

// ScreenClient is the client the record on screen is about ("": none), to
// be written out job by job with what the agency did for them.
func ScreenClient(s *OnScreen) string {
	if s == nil || s.NotRead || s.Type == ScreenJob {
		return ""
	}
	return s.CompanyID
}

// ScreenJobID is the job open on screen ("": none), the one "find
// candidates for this job" means.
func ScreenJobID(s *OnScreen) string {
	if s == nil || s.NotRead || s.Type != ScreenJob || s.Job == nil {
		return ""
	}
	return s.Job.ID
}

// screenSections is what the AI sees of the record open on screen (none: nothing open).
func screenSections(s *OnScreen, labels Labels, text catchUpText, day func(time.Time) string) []Section {
	if s == nil {
		return nil
	}
	title, has := ScreenTitle, func(what string) string { return "The recruiter has " + what + " open" }
	if s.Remembered {
		title, has = RememberedTitle, func(what string) string { return "This chat was last about " + what + " (not open on screen now)" }
	}
	what := map[string]string{ScreenJob: "a job", ScreenCompany: "a company (a client)", ScreenContact: "a contact at a client"}[s.Type]
	if s.NotRead {
		return []Section{{Title: title, Text: has(what) + " that they may not see in full: nothing is known of it here."}}
	}
	var b strings.Builder
	switch s.Type {
	case ScreenJob:
		if s.Job == nil {
			return nil
		}
		b.WriteString(has("this job") + ": \"this job\", \"this role\" or \"it\" means it. Its details follow.\n")
		switch {
		case s.NoApps:
			b.WriteString("Its candidates: not known (the recruiter may not see the pipeline).")
		case len(s.Apps) == 0:
			b.WriteString("No candidates in its running.")
		default:
			apps := s.Apps[:min(len(s.Apps), screenApps)]
			parts := make([]string, len(apps))
			for i, a := range apps {
				parts[i] = fmt.Sprintf("%s (%s since %s)", labels.of(a.CandidateID), stageWords[a.Stage], day(a.Since))
			}
			if len(s.Apps) > screenApps {
				parts = append(parts, fmt.Sprintf("and %d more", len(s.Apps)-screenApps))
			}
			b.WriteString("Its candidates still in the running: " + strings.Join(parts, ", ") + ".")
		}
		out, of := []Section{{Title: title, Text: b.String()}}, "The job open on screen: "
		if s.Remembered {
			of = "The job this chat was about: "
		}
		for _, j := range JobSections(*s.Job) {
			out = append(out, Section{Title: of + j.Title, Text: text.row(j.Text, maxDescription)})
		}
		return out
	case ScreenCompany:
		fmt.Fprintf(&b, "%s: \"this client\", \"this company\" or \"they\" means it.", has("the client "+clip(strings.TrimSpace(s.Company), 120)))
	case ScreenContact:
		who := "a contact"
		if s.ContactID != "" {
			who += ", " + labels.of(s.ContactID) + ","
		}
		b.WriteString(has(who) + " (not named here): \"this contact\", \"him\" or \"her\" means them.")
		if s.Title != nil && strings.TrimSpace(*s.Title) != "" {
			b.WriteString(" Their job title: " + clip(redact.Scrub(strings.TrimSpace(*s.Title), redact.Identity{}), 120) + ".")
		}
		if c := strings.TrimSpace(s.Company); c != "" {
			fmt.Fprintf(&b, " They work at the client %s.", clip(c, 120))
		} else {
			b.WriteString(" Their company is not known here.")
		}
	default:
		return nil
	}
	if s.Industry != nil && strings.TrimSpace(*s.Industry) != "" {
		b.WriteString("\nIndustry: " + clip(strings.TrimSpace(*s.Industry), 120))
	}
	if s.About != nil && strings.TrimSpace(*s.About) != "" {
		b.WriteString("\nWhat the client does: " + text.row(*s.About, screenAbout))
	}
	return []Section{{Title: title, Text: b.String()}}
}
