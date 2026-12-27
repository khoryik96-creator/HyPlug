package leads

// Pitching a candidate to a company that is hiring (1.283.0): pure rules, no
// database. Who can be pitched to a lead's company, whether the company has
// that very job open with the agency already, and the email, drafted from a
// plain template: never the candidate's name, employer, contact details or
// pay. A person reads, changes and sends it.

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// Standing is what HyPlug knows against pitching a candidate to a company.
type Standing struct {
	WorksThere bool // it is where they work now
	OnTheirJob bool // on one of its jobs in HyPlug, now or before: the company has seen them
	Placed     bool // marked Placed, or still where the agency placed them
	NotLooking bool // marked Not looking
}

// PitchStateOf says whether a candidate can be pitched to a lead's company,
// or why not. (Those who withdrew consent are never listed at all.)
func PitchStateOf(s Standing, pitched bool) api.LeadPitchState {
	switch {
	case pitched:
		return api.LeadPitchStatePitched
	case s.WorksThere:
		return api.LeadPitchStateWorksThere
	case s.OnTheirJob:
		return api.LeadPitchStateOnTheirJob
	case s.Placed:
		return api.LeadPitchStatePlaced
	case s.NotLooking:
		return api.LeadPitchStateNotLooking
	}
	return api.LeadPitchStateOk
}

var (
	bracketed  = regexp.MustCompile(`\([^)]*\)|\[[^\]]*\]`)
	titleBreak = regexp.MustCompile(`\s+[-–—]\s+|\s*[|,/]\s*`)
	employedAt = regexp.MustCompile(`(?i)\s+at\s+|\s*[@|]\s*`)
	// legalWords end a company's registered name: "Maju Foods (M) Sdn. Bhd." is "Maju Foods" in an email.
	legalWords = regexp.MustCompile(`(?i)[\s,]*(\((m|malaysia)\)\s*)?\b(sdn\.?\s*bhd|berhad|bhd|pte\.?\s*ltd|pvt\.?\s*ltd|ltd|limited|inc|llc|plc|gmbh|corp|corporation)\b\.?\s*$`)
)

// SameJob says whether an ad's title and a job's name the same job: the same
// words whatever is in brackets, or the one is the other with something
// after a dash or comma ("Accountant" and "Accountant - Petaling Jaya", but
// not "Accountant - Tax" and "Accountant - Treasury", nor "Senior Accountant").
func SameJob(ad, job string) bool {
	a, b := bracketed.ReplaceAllString(ad, " "), bracketed.ReplaceAllString(job, " ")
	wa, wb := titleWords(a), titleWords(b)
	if wa == "" || wb == "" {
		return false
	}
	return wa == wb || titleWords(titleBreak.Split(strings.TrimSpace(a), 2)[0]) == wb || wa == titleWords(titleBreak.Split(strings.TrimSpace(b), 2)[0])
}

func titleWords(s string) string {
	return strings.Join(strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) }), " ")
}

// agencies are other recruiters, who advertise their clients' jobs: nobody is
// told of a pitch to one by itself (Malaysian ones are "Agensi Pekerjaan ...").
var agencies = regexp.MustCompile(`(?i)\b(agensi pekerjaan|employment agency|recruit(ment|ing|ers?)|staffing|manpower|head ?hunt(ers?|ing)|executive search|` +
	`michael page|robert walters|robert half|randstad|adecco|hays|persol|kelly services|monroe consulting|reeracoen|pasona)\b`)

// IsAgency says whether a company's name is another recruitment agency's.
func IsAgency(company string) bool { return agencies.MatchString(company) }

// PitchPerson is a candidate as the email describes them. Employer is only
// to keep it out.
type PitchPerson struct {
	Title, Employer, Place string
	Skills                 []string
	Notice                 *Notice // nil: not known
}

// Notice is how long before they can start: 0 is at once; unit day, week or month.
type Notice struct {
	Value int
	Unit  string
}

const (
	pitchedSkills = 4  // named in the email
	skillLetters  = 40 // longer ones are sentences, not skills
)

// PitchDraft drafts the email pitching a candidate, unnamed, for an ad.
func PitchDraft(title, company, place, ad string, c PitchPerson) Draft {
	role := strings.Join(strings.Fields(bracketed.ReplaceAllString(title, " ")), " ")
	if role == "" {
		role = strings.TrimSpace(title)
	}
	where := ""
	if p := strings.TrimSpace(place); p != "" {
		where = " (" + p + ")"
	}
	opening := "I saw that " + plainCompany(company) + " is hiring for its " + role + " role" + where + ". I have someone who could suit it"
	if lines := pitchLines(ad, c); len(lines) > 0 {
		opening += ":\n\n• " + strings.Join(lines, "\n• ")
	} else {
		opening += "."
	}
	return Draft{Subject: role + ": a candidate who could suit you",
		Body: "Hi,\n\n" + opening + "\n\nShall I set up a call with them? I can send you more about them today.\n\nBest regards,"}
}

// pitchLines is what the email says of them: what is known.
func pitchLines(ad string, c PitchPerson) []string {
	var out []string
	if t := roleAlone(c.Title, c.Employer); t != "" {
		out = append(out, "Current role: "+t)
	}
	if s := skillsFor(ad, c); len(s) > 0 {
		out = append(out, "Strong in: "+strings.Join(s, ", "))
	}
	if p := strings.TrimSpace(c.Place); p != "" {
		out = append(out, "Based in "+p)
	}
	if n := c.Notice.words(); n != "" {
		out = append(out, n)
	}
	return out
}

func (n *Notice) words() string {
	switch {
	case n == nil || n.Value < 0:
		return ""
	case n.Value == 0:
		return "Can start immediately"
	case n.Value == 1:
		return "Can start after 1 " + n.Unit + "'s notice"
	}
	return "Can start after " + strconv.Itoa(n.Value) + " " + n.Unit + "s' notice"
}

// plainCompany is a company's name without its legal words.
func plainCompany(name string) string {
	if short := strings.TrimSpace(legalWords.ReplaceAllString(name, "")); short != "" {
		return short
	}
	return strings.TrimSpace(name)
}

// roleAlone is someone's title without where they work ("Finance Manager at
// Contoh Berhad"); "" when their employer's name is part of the title itself.
func roleAlone(title, employer string) string {
	t := strings.TrimSpace(employedAt.Split(strings.TrimSpace(title), 2)[0])
	if namesEmployer(t, employer) {
		return ""
	}
	return t
}

func namesEmployer(text, employer string) bool {
	e := titleWords(plainCompany(employer))
	return e != "" && strings.Contains(" "+titleWords(text)+" ", " "+e+" ")
}

// skillsFor is the skills to name: those the ad asks for, else their first ones.
func skillsFor(ad string, c PitchPerson) []string {
	var asked, others []string
	seen := map[string]bool{}
	for _, s := range c.Skills {
		s = strings.TrimSpace(s)
		key := strings.ToLower(s)
		if s == "" || seen[key] || utf8.RuneCountInString(s) > skillLetters || namesEmployer(s, c.Employer) {
			continue
		}
		seen[key] = true
		if hasWords(ad, s) {
			asked = append(asked, s)
		} else {
			others = append(others, s)
		}
	}
	if len(asked) > 0 {
		return asked[:min(len(asked), pitchedSkills)]
	}
	return others[:min(len(others), pitchedSkills-1)]
}

// hasWords says whether words are in a text, whole and in any case ("SAP" is
// not in "sapphire").
func hasWords(text, words string) bool {
	text, words = strings.ToLower(text), strings.ToLower(words)
	for from := 0; ; {
		at := strings.Index(text[from:], words)
		if at < 0 {
			return false
		}
		at += from
		before, _ := utf8.DecodeLastRuneInString(text[:at])
		after, _ := utf8.DecodeRuneInString(text[at+len(words):])
		if !letterOrDigit(before) && !letterOrDigit(after) {
			return true
		}
		from = at + len(words)
	}
}

func letterOrDigit(r rune) bool {
	return r != utf8.RuneError && (unicode.IsLetter(r) || unicode.IsDigit(r))
}
