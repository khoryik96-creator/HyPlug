package assistant

// What Bola can look up (1.301.0): each look-up's name, how the AI writes it
// and what it gives, and the permissions a role needs for it. The AI is told
// of those the recruiter's role allows, and by name of those it does not, so
// it says "your role does not show this" and never "HyPlug has no such thing".

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// LookUpTitle heads the list of look-ups. The AI worker looks for it by name
// (bola_look_up.TITLE): the AI is told how to ask for one only beside it.
const LookUpTitle = "What you can look up in HyPlug"

// lookUpKind is one of the look-ups.
type lookUpKind struct {
	name  string
	how   string           // what follows its name, as the AI writes it ("": nothing)
	gives string           // what it gives, for the AI
	main  string           // the argument a bare value is: "contacts | Northwind"
	needs []api.Permission // all of them, else it is not the recruiter's to ask
	read  func(ctx context.Context, l *looker, ask lookUpAsk) (string, error)
}

func (k *lookUpKind) allowed(p authz.Principal) bool {
	for _, n := range k.needs {
		if !p.Can(n) {
			return false
		}
	}
	return true
}

// lookUpAsk is one look-up as asked for.
type lookUpAsk struct {
	of   *lookUpKind
	args map[string]string
}

// lookUpWords are other words for the arguments the look-ups take.
var lookUpWords = map[string]string{
	"client": "company", "employer": "company", "candidate": "who", "contact": "who", "person": "who", "about": "who", "of": "who", "name": "who",
	"title": "job", "role": "job", "q": "search", "query": "search", "words": "search", "keyword": "search", "keywords": "search", "skill": "search", "skills": "search",
	"since": "from", "start": "from", "until": "to", "till": "to", "end": "to", "recruiter": "owner", "consultant": "owner", "colleague": "owner", "stage": "status",
}

// readLookUp reads "contacts | company: Northwind Trading"; false when there
// is no such look-up.
func readLookUp(line string) (lookUpAsk, bool) {
	parts := strings.Split(line, "|")
	name := strings.ReplaceAll(strings.ToLower(strings.TrimSpace(parts[0])), " ", "_")
	for i := range lookUps {
		k := &lookUps[i]
		if k.name != name && k.name != name+"s" && k.name+"s" != name {
			continue
		}
		if k.name != name && isLookUp(name) { // "job" is its own, not "jobs"
			continue
		}
		ask := lookUpAsk{of: k, args: map[string]string{}}
		for _, p := range parts[1:] {
			key, value, named := strings.Cut(p, ":")
			key = strings.ToLower(strings.TrimSpace(key))
			if !named || strings.Contains(key, " ") {
				key, value = k.main, p
			} else if of := lookUpWords[key]; of != "" {
				key = of
			}
			if value = strings.Trim(strings.TrimSpace(value), `"“”'`); value != "" && key != "" {
				ask.args[key] = clipRunes(value, 200)
			}
		}
		return ask, true
	}
	return lookUpAsk{}, false
}

func isLookUp(name string) bool {
	for _, k := range lookUps {
		if k.name == name {
			return true
		}
	}
	return false
}

// LookUpSection is what the AI is told it can look up for p: nil when there
// is nothing.
func LookUpSection(p authz.Principal, now time.Time, zone *time.Location) *Section {
	var b strings.Builder
	var not []string
	fmt.Fprintf(&b, "Today is %s.", now.In(zoneOr(zone)).Format("Monday 2 January 2006"))
	n := 0
	for i := range lookUps {
		k := &lookUps[i]
		if !k.allowed(p) {
			not = append(not, strings.ReplaceAll(k.name, "_", " "))
			continue
		}
		n++
		b.WriteString("\n" + k.name)
		if k.how != "" {
			b.WriteString(" | " + k.how)
		}
		b.WriteString(" = " + k.gives)
	}
	if n == 0 {
		return nil
	}
	if len(not) > 0 {
		b.WriteString("\nNot shown to the recruiter's role (say so if asked, HyPlug does have them): " + strings.Join(not, ", ") + ".")
	}
	return &Section{Title: LookUpTitle, Text: b.String()}
}

// is reports an argument that says yes: "mine: yes".
func (a lookUpAsk) is(key string) bool {
	return isOneOf(strings.ToLower(a.args[key]), "yes", "true", "1", "y", "me", "mine")
}

// oneOf is the argument as one of the words HyPlug knows, "" when it is not
// given; an error that names them when it is another.
func (a lookUpAsk) oneOf(key string, words ...string) (string, error) {
	v := strings.ReplaceAll(strings.ToLower(a.args[key]), " ", "_")
	if v == "" || isOneOf(v, "any", "all") {
		return "", nil
	}
	for _, w := range words {
		if v == w {
			return w, nil
		}
	}
	return "", inWords(fmt.Sprintf("%q is no %s HyPlug knows. Those there are: %s.", a.args[key], key, strings.Join(words, ", ")))
}

var writtenDay = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// day is the argument as a day (2026-12-31), or otherwise when none is given.
func (a lookUpAsk) day(key string, otherwise time.Time, zone *time.Location) (time.Time, error) {
	v := strings.ToLower(a.args[key])
	switch {
	case v == "":
		return otherwise, nil
	case writtenDay.MatchString(v):
		if d, err := time.ParseInLocation("2006-01-02", v, zone); err == nil {
			return d, nil
		}
	}
	return time.Time{}, inWords(fmt.Sprintf("Write days as YYYY-MM-DD (%s was %q).", key, a.args[key]))
}

// lookUps are all there are, in the order the AI is told of them.
var lookUps []lookUpKind

func init() { //nolint:gochecknoinits // the readers look the list up themselves
	const (
		company = "company: NAME"
		who     = "who: LABEL or NAME"
		days    = "from: YYYY-MM-DD | to: YYYY-MM-DD"
		owner   = "owner: COLLEAGUE or me"
		about   = "who: LABEL or NAME (or company: NAME, or job: TITLE)"
	)
	companies := api.PermissionCompaniesRead
	needs := func(p ...api.Permission) []api.Permission { return p }
	lookUps = []lookUpKind{
		{"totals", "", "how many candidates, companies, contacts and jobs HyPlug holds", "", nil, lookUpTotals},
		{"client", company, "a company's details, how many contacts and jobs it has, its open jobs, what is saved of it", "company", needs(companies), lookUpClient},
		{"clients", "search: WORDS | type: client or prospect | " + owner + " | quiet: DAYS not touched", "the companies that match", "search", needs(companies), lookUpClients},
		{"terms", company, "the terms of business signed with a client (fee, guarantee, payment) and, for a role that sees fees, what was billed", "company", needs(companies), lookUpTerms},
		{"benefits", company, "a client's staff benefits and what it asks before an offer", "company", needs(companies), lookUpBenefits},
		{"contacts", company + " | search: WORDS", "the people at a client, counted and listed (or, with search alone, contacts anywhere)", "company", needs(api.PermissionContactsRead), lookUpContacts},
		{"contact", who, "one contact in full", "who", needs(api.PermissionContactsRead), lookUpContact},
		{"jobs", company + " | search: WORDS | status: open, on_hold, filled or closed | " + owner, "the jobs that match (all parts may be left out)", "search", needs(api.PermissionJobsRead), lookUpJobs},
		{"job", "job: TITLE | company: NAME", "one job in full: salary budget, description, its candidates by stage, ads, retainer", "job", needs(api.PermissionJobsRead), lookUpJob},
		{"candidates", "search: WORDS | tag: TAG | " + owner, "candidates by name, job title, company or skill", "search", needs(api.PermissionCandidatesRead), lookUpCandidates},
		{"candidate", who, "one candidate in full: profile, current and expected salary, work history, the jobs they are on", "who", needs(api.PermissionCandidatesRead), lookUpCandidate},
		{"notes", about, "the notes, calls and meetings written on a candidate, contact, client or job", "who", needs(api.PermissionNotesRead), lookUpNotes},
		{"emails", who, "the emails HyPlug sent to a candidate or contact", "who", needs(api.PermissionEmailsRead), lookUpEmails},
		{"history", about, "who changed what on a record", "who", needs(api.PermissionNotesActivityRead), lookUpHistory},
		{"interviews", days + " | mine: yes", "interviews of those days with their feedback", "", needs(api.PermissionInterviewsRead), lookUpInterviews},
		{"calendar", days, "the recruiter's own calendar", "", needs(api.PermissionCalendarsUse), lookUpCalendar},
		{"offers", "status: draft, pending_approval, approved, sent, accepted, declined or withdrawn | " + company, "offers, with their pay", "status", needs(api.PermissionOffersRead), lookUpOffers},
		{"placements", company + " | " + owner + " | " + days + " (their start) | invoice: not_invoiced, invoiced or paid | status: active, fell_through, cancelled or backed_out", "placements with their fees, pay, invoices and guarantees", "company", needs(api.PermissionPlacementsRead), lookUpPlacements},
		{"performance", days + " | " + owner, "what each colleague did: calls, meetings, CVs sent, interviews, placements, fees", "owner", needs(api.PermissionReportsRead), lookUpPerformance},
		{"report", days, "the agency's funnel, sources, placements by recruiter, time to fill", "", needs(api.PermissionReportsRead), lookUpReport},
		{"forecast", "", "the fees expected from the pipeline, by month and recruiter", "", needs(api.PermissionReportsForecastRead), lookUpForecast},
		{"pipeline", owner + " | stuck: DAYS", "candidates by stage and job, and who has not moved for long", "owner", needs(api.PermissionPipelineRead), lookUpPipeline},
		{"leads", "search: WORDS | status: new, to_contact, contacted, follow_up, client or ignored", "job leads: companies hiring elsewhere", "search", needs(api.PermissionLeadsRead), lookUpLeads},
		{"claims", days + " | status: draft, submitted, approved, rejected or paid | mine: yes", "expense claims", "status", needs(api.PermissionClaimsCreate), lookUpClaims},
		{"tasks", "", "the recruiter's tasks", "", needs(api.PermissionAutomationsTasksRead), lookUpTasks},
		{"folders", "type: candidate, contact, company or lead", "the recruiter's folders", "type", needs(api.PermissionFoldersUse), lookUpFolders},
		{"team", "", "the colleagues in HyPlug with their roles, and the teams", "", nil, lookUpTeam},
	}
}
