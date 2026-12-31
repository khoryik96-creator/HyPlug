package assistant

// What Bola can look up (1.301.0): each look-up's name, how the AI writes it
// and what it gives, and the permissions a role needs for it. The AI is told
// of those the recruiter's role allows, and by name of those it does not, so
// it says "your role does not show this" and never "HyPlug has no such thing".

import (
	"context"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strconv"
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

// takes reports an argument the look-up reads: one it is written with.
func (k *lookUpKind) takes(key string) bool {
	return strings.Contains(" "+k.how, " "+key+": ") || key == "mine" && k.takes("owner")
}

// lookUpAsk is one look-up as asked for.
type lookUpAsk struct {
	of   *lookUpKind
	args map[string]string
}

// lookUpWords are other words for the arguments the look-ups take: the first
// of them that a look-up does take is meant.
var lookUpWords = map[string][]string{
	"client": {"company", "search"}, "employer": {"company", "search"}, "at": {"company", "search"}, "company": {"search"},
	"candidate": {"who", "search"}, "contact": {"who", "search"}, "person": {"who", "search"}, "name": {"who", "job", "search", "company"},
	"about": {"who", "company", "search"}, "of": {"who", "company", "search"},
	"title": {"job", "search"}, "role": {"job", "search"}, "position": {"job", "search"},
	"search": {"job"}, "q": {"search", "job"}, "query": {"search", "job"}, "words": {"search", "job"}, "text": {"search"}, "keyword": {"search", "job"}, "keywords": {"search", "job"},
	"skills": {"skill"}, "tags": {"tag"}, "industry": {"cv"}, "sector": {"industry", "cv"}, "resume": {"cv"}, "profile": {"cv"},
	"location": {"place"}, "town": {"place"}, "city": {"place"}, "country": {"place"}, "in": {"place"},
	"salary": {"expects"}, "expected": {"expects"}, "since": {"from"}, "start": {"from"}, "until": {"to"}, "till": {"to"}, "end": {"to"},
	"recruiter": {"owner"}, "consultant": {"owner"}, "colleague": {"owner"}, "stage": {"status"}, "sort": {"by"}, "order": {"by"}, "signed": {"from"},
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
			} else if !k.takes(key) {
				if i := slices.IndexFunc(lookUpWords[key], k.takes); i >= 0 {
					key = lookUpWords[key][i]
				}
			}
			if value = strings.TrimSpace(value); key != "cv" { // there a phrase is one by its quotes
				value = strings.TrimSpace(strings.Trim(value, `"“”'`))
			}
			if value != "" && key != "" {
				if had := ask.args[key]; had != "" { // "company: Northwind | title: engineer", both a candidate's search
					value = had + map[bool]string{true: ", ", false: " "}[key == "skill" || key == "tag"] + value
				}
				ask.args[key] = clipRunes(value, 200)
			}
		}
		return ask, true
	}
	return lookUpAsk{}, false
}

// unused says which parts of a look-up it has no use for: what it gives is
// not narrowed by them, and must not be told as if it were ("clients | on: a
// job" would give them all).
func (a lookUpAsk) unused() string {
	var not []string
	for _, key := range slices.Sorted(maps.Keys(a.args)) {
		if !a.of.takes(key) {
			not = append(not, strconv.Quote(key))
		}
	}
	if len(not) == 0 {
		return ""
	}
	return "(This look-up takes no " + strings.Join(not, " or ") + ": what follows is not narrowed by it.)\n"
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

// number is the argument as a number of days, at least least and cut at most;
// nil when none is given.
func (a lookUpAsk) number(key string, least, most int) (*int, error) {
	v := strings.ToLower(a.args[key])
	if v == "" {
		return nil, nil //nolint:nilnil // nil: not asked for
	}
	n, err := strconv.Atoi(strings.TrimRight(v, "days ")) // "30 days"
	if err != nil || n < least {
		return nil, inWords(fmt.Sprintf("Write %s as a number of days (it was %q).", key, a.args[key]))
	}
	n = min(n, most)
	return &n, nil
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
		more    = owner + " | folder: NAME | quiet: DAYS nobody was in touch"
		about   = "who: LABEL or NAME (or company: NAME, or job: TITLE)"
	)
	companies := api.PermissionCompaniesRead
	needs := func(p ...api.Permission) []api.Permission { return p }
	lookUps = []lookUpKind{
		{"totals", "", "how many candidates, companies, contacts and jobs HyPlug holds", "", nil, lookUpTotals},
		{"client", company, "a company's details, how many contacts and jobs it has, its open jobs, what is saved of it", "company", needs(companies), lookUpClient},
		{"clients", "search: NAME | industry: WORDS | place: TOWN, not a country | type: client or prospect | " + more, "the companies that match all of it, counted and listed", "search", needs(companies), lookUpClients},
		{"terms", company, "the terms of business signed with a client (fee, guarantee, payment) and, for a role that sees fees, what was billed", "company", needs(companies), lookUpTerms},
		{"rates", "by: highest or lowest fee, longest or shortest guarantee, longest or shortest payment, newest or oldest signed | " + owner + " | " + days + " (when signed)", "the terms of every client side by side: the highest, lowest, average and usual fee, guarantee and time to pay, with whose they are, and who has none saved", "by", needs(companies), lookUpRates},
		{"benefits", company, "a client's staff benefits and what it asks before an offer", "company", needs(companies), lookUpBenefits},
		{"contacts", company + " | search: NAME or JOB TITLE | role: what they do in hiring, as HR or hiring manager | status: active or left | " + more, "the people at a client, counted and listed (or, with no company, those anywhere that match all of it)", "company", needs(api.PermissionContactsRead), lookUpContacts},
		{"contact", who, "one contact in full, with the files on their page", "who", needs(api.PermissionContactsRead), lookUpContact},
		{"jobs", company + " | job: TITLE | place: TOWN | status: open, on_hold, filled or closed | " + owner, "the jobs that match all of it, counted and listed (all parts may be left out)", "job", needs(api.PermissionJobsRead), lookUpJobs},
		{"job", "job: TITLE | company: NAME", "one job in full: salary budget, description, job brief (what the client asked for on calls), its candidates by stage, ads, retainer, files", "job", needs(api.PermissionJobsRead), lookUpJob},
		{"candidates", "search: NAME, JOB TITLE or COMPANY | skill: SKILL | cv: WORDS in their CV or profile (AND, OR, NOT) | place: TOWN or COUNTRY | tag: TAG | availability: looking, passive, not_looking or placed | notice: DAYS at most | expects: the most a month, as MYR 8000 | " + more, "the candidates that match all of it, counted and listed; for what someone knows or did use cv alone: it finds a skill or job title wherever their CV or profile says it, skill only where it was filled in", "search", needs(api.PermissionCandidatesRead), lookUpCandidates},
		{"candidate", who, "one candidate in full: profile, current and expected salary, work history, the jobs they are on, their files", "who", needs(api.PermissionCandidatesRead), lookUpCandidate},
		{"notes", about + " | search: WORDS in them", "the notes, calls and meetings written on a candidate, contact, client or job, with colleagues' replies", "who", needs(api.PermissionNotesRead), lookUpNotes},
		{"emails", who + " | search: WORDS in them", "the emails HyPlug sent to a candidate or contact", "who", needs(api.PermissionEmailsRead), lookUpEmails},
		{"history", about, "who changed what on a record", "who", needs(api.PermissionNotesActivityRead), lookUpHistory},
		{"interviews", days + " | mine: yes", "interviews of those days with their feedback", "", needs(api.PermissionInterviewsRead), lookUpInterviews},
		{"calendar", days, "the recruiter's own calendar", "", needs(api.PermissionCalendarsUse), lookUpCalendar},
		{"offers", "status: draft, pending_approval, approved, sent, accepted, declined or withdrawn | " + company, "offers, with their pay", "status", needs(api.PermissionOffersRead), lookUpOffers},
		{"placements", company + " | " + owner + " | " + days + " (their start) | invoice: not_invoiced, invoiced or paid | status: active, fell_through, cancelled or backed_out", "placements with their fees, pay, invoices, guarantees and the files kept with them", "company", needs(api.PermissionPlacementsRead), lookUpPlacements},
		{"performance", days + " | " + owner, "what each colleague did: calls, meetings, CVs sent, interviews, placements, fees", "owner", needs(api.PermissionReportsRead), lookUpPerformance},
		{"report", days, "the agency's funnel, sources, placements by recruiter, time to fill", "", needs(api.PermissionReportsRead), lookUpReport},
		{"forecast", "", "the fees expected from the pipeline, by month and recruiter", "", needs(api.PermissionReportsForecastRead), lookUpForecast},
		{"pipeline", owner + " | stuck: DAYS", "candidates by stage and job, and who has not moved for long", "owner", needs(api.PermissionPipelineRead), lookUpPipeline},
		{"leads", "search: COMPANY or JOB TITLE | place: TOWN | status: new, to_contact, contacted, follow_up, client or ignored", "job leads: companies hiring elsewhere", "search", needs(api.PermissionLeadsRead), lookUpLeads},
		{"claims", days + " | status: draft, submitted, approved, rejected or paid | mine: yes", "expense claims", "status", needs(api.PermissionClaimsCreate), lookUpClaims},
		{"tasks", "", "the recruiter's tasks", "", needs(api.PermissionAutomationsTasksRead), lookUpTasks},
		{"folders", "type: candidate, contact, company or lead", "the recruiter's folders and how many are in each", "type", needs(api.PermissionFoldersUse), lookUpFolders},
		{"team", "", "the colleagues in HyPlug with their roles, and the teams", "", nil, lookUpTeam},
	}
}
