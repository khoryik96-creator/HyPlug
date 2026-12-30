package jobs

// A job as a first message to a candidate may tell of it: what it is and
// where, never whose. Rules only, no AI, so the message is there at once.

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
)

// BlindBrief is a job without its client. What is not known, or could only
// be told by naming the client, is "".
type BlindBrief struct {
	Title  string // the job's title, the client's name taken out
	Client string // what its ad says instead of the client's name ("a leading Malaysian bank")
	Place  string // its town, state or country: never an address
	Setup  string // on-site, hybrid or remote
	Type   string // full-time, contract, ...
}

// BlindBrief is what a message to a candidate may say of a job, for other
// modules; NOT_FOUND when it is missing.
func (m *Module) BlindBrief(ctx context.Context, tx pgx.Tx, jobID string) (BlindBrief, error) {
	q := store.New(tx)
	job, err := getRow(ctx, q, jobID)
	if err != nil {
		return BlindBrief{}, err
	}
	c, err := m.service.clientOf(ctx, tx, jobID)
	if err != nil {
		return BlindBrief{}, err
	}
	ads, err := q.ListJobAds(ctx, jobID)
	if err != nil {
		return BlindBrief{}, err
	}
	out := BlindBrief{
		Title: titleWithoutClient(job.Title, c), Place: placeWithoutClient(said(job.Location), said(job.Country), c),
		Setup: spokenSetups[said(job.WorkArrangement)], Type: spokenTypes[said(job.WorkType)],
	}
	for _, ad := range ads { // newest first
		// The client may have got another name since it was described.
		if d := said(ad.ClientDescription); d != "" && !givesAway(d, c) {
			first, _, _ := strings.Cut(d, ". ")
			out.Client = lowerArticle(strings.TrimRight(first, " ."))
			break
		}
	}
	return out, nil
}

func said(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}

var (
	spokenSetups = map[string]string{"onsite": "on-site", "hybrid": "hybrid", "remote": "remote"}
	spokenTypes  = map[string]string{
		"full_time": "full-time", "part_time": "part-time", "contract": "contract", "temporary": "temporary", "internship": "internship",
	}
)

// cut stands where the client's name was, until what joined it to the rest
// of the title is taken out too.
const cut = "\x00"

var (
	aloneInBrackets = regexp.MustCompile(`(?i)\s*[(\[]\s*(?:at|for|with|client)?[\s:]*\x00\s*[)\]]`)
	joinedToIt      = regexp.MustCompile(`(?i)(?:\s*[-–—|/,:;@•·]+|\s+(?:at|for|with|in|of|by|from))\s*\x00(\s*(?:$|[-–—|/,:;•·()\[\]]))`)
	afterBracket    = regexp.MustCompile(`([(\[])[\s\-–—|/,:;•·]+`)
	beforeBracket   = regexp.MustCompile(`[\s\-–—|/,:;•·]+([)\]])`)
	emptyBrackets   = regexp.MustCompile(`\s*(?:\(\s*\)|\[\s*\])`)
	spaceBeforeMark = regexp.MustCompile(`\s+([,:;])`)
)

// titleWithoutClient is a job's title with the client's name, and what
// joined it to the rest, taken out: "Finance Manager" from "Finance Manager
// (Maju Foods)", "Maju Foods - Finance Manager" or "Finance Manager at
// Maju"; "" when nothing else is in it.
func titleWithoutClient(title string, c Client) string {
	text := title
	for _, re := range titleNames(c) {
		for range 5 { // a match takes the character after it: "Maju/Maju" needs a second pass
			next := re.ReplaceAllString(text, "${1}"+cut+"${4}")
			if next == text {
				break
			}
			text = next
		}
	}
	if strings.Contains(text, cut) {
		text = aloneInBrackets.ReplaceAllString(text, "")
		text = joinedToIt.ReplaceAllString(text, "$1")
		text = strings.ReplaceAll(text, cut, " ")
		text = afterBracket.ReplaceAllString(text, "$1")
		text = beforeBracket.ReplaceAllString(text, "$1")
		text = emptyBrackets.ReplaceAllString(text, "")
		text = strings.Trim(text, " \t-–—|/,:;@•·")
	}
	return spaceBeforeMark.ReplaceAllString(strings.Join(strings.Fields(text), " "), "$1")
}

// titleNames are what a title may call the client: its names as an ad may
// write them, and the letters it is known by. A word any job may have
// ("Sales" of a client called Sales Contoh) is no name in a title.
func titleNames(c Client) []*regexp.Regexp {
	aJobs := func(s string) bool { return jobWords[strings.ToLower(s)] }
	short := ShortName(c)
	if aJobs(short) {
		short = ""
	}
	var out []*regexp.Regexp
	if re := namesPattern(slices.DeleteFunc(ClientNames(c), aJobs), short); re != nil {
		out = append(out, re)
	}
	if re := lettersPattern(c); re != nil {
		out = append(out, re)
	}
	return out
}

// givesAway reports whether text names the client, or says the letters it is
// known by.
func givesAway(text string, c Client) bool {
	letters := lettersPattern(c)
	return NamesClient(text, c) || letters != nil && letters.MatchString(text)
}

// lettersPattern finds the letters a client is known by, with the groups of
// namesPattern; nil when it has none.
func lettersPattern(c Client) *regexp.Regexp {
	letters := knownBy(c.Name)
	if len(letters) == 0 {
		return nil
	}
	return regexp.MustCompile(`(^|[^\p{L}\p{N}])(` + strings.Join(letters, "|") + `)('s|’s)?($|[^\p{L}\p{N}])`)
}

// knownBy are the letters a client may be called by, in capitals: "CDB" and
// "CD" for Contoh Digital Berhad, or its name when it is two letters (too
// short to look for in a whole ad). Letters many titles have (HR, CFO) and
// those of towns and countries (KL, UK) are left out. Longest first.
func knownBy(name string) []string {
	core := strings.Trim(coreName(name), " ,")
	letters := func(s string) string {
		var out []rune
		for _, w := range strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '\'' && r != '’' }) {
			if r, _ := utf8.DecodeRuneInString(w); unicode.IsUpper(r) {
				out = append(out, r)
			}
		}
		return string(out)
	}
	var out []string
	for _, l := range []string{letters(name), letters(core), core} {
		n := utf8.RuneCountInString(l)
		if n < 2 || n > 6 || l != strings.ToUpper(l) || strings.ContainsAny(l, " ") || jobLetters[l] || placeLetters[l] || slices.Contains(out, l) {
			continue
		}
		out = append(out, regexp.QuoteMeta(l))
	}
	return out
}

func wordSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

var (
	// jobWords are words of job titles that a company may be named after too.
	jobWords = wordSet(`account accounts accounting admin advisory analytics architect asset assurance audit automation automotive
		aviation beauty brand branding business care chemical civil claims clinical cloud commerce commercial compliance
		construction consumer content contract corporate creative credit customer cyber data design development electrical
		electronics engineering enterprise estate events facilities fashion finance financial fintech fleet food foods fund game
		gaming health healthcare home hospitality hotel human industrial information infrastructure innovation insurance
		investment knowledge lead learning legal life logistics maintenance manufacturing marine market marketing mechanical
		media medical merchandising mobile motor network nursing office operations payment payments payroll people pharma
		pharmacy planning platform plant portfolio private process procurement product production professional program project
		property public quality recruitment regional research resource resources retail risk safety sales science security senior
		service shipping social software sourcing store strategic strategy supply support sustainability system talent tax
		technical telecom test testing trade trading training transport travel treasury venture warehouse wealth web workplace`)
	// jobLetters are letters of job titles that a company's initials may be too.
	jobLetters = wordSet(`AI AML AP API AR AVP AWS BA BD BI BIM CAD CEO CFO CHRO CIO CISO CMO COO CPA CRM CRO CS CSR CTO CX DBA EA EHS
		ER ERP ESG EVP FX GIS GL GM GRC GST HR HRBP HSE IFRS IOS IOT IP IT KYC MD ML OT PA PHP PLC PM PMO PR PWM QA QC QS RF RM RPA
		SA SAP SCM SE SEM SEO SQL SRE SVP TA UI UX VAT VP`)
	// placeLetters are towns, states, regions and countries as people write them.
	placeLetters = wordSet(`KL PJ JB KK KB KT BP SP SJ USJ TTDI KLCC KLIA MY SG ID TH VN PH HK CN TW JP KR IN LK BD PK AU NZ UK US USA UAE
		EU KSA NS NY LA SF HCM HCMC BKK SEA APAC ASEAN EMEA GCC ANZ CBD`)
)
