package leads

// Internet search results as Lead finder and Job leads show them: only
// direct job ads (job sites' ad pages and careers pages, never listings,
// searches, articles or blogs), on the sites asked for, each ad once, with
// the job and the company read from the result's title and words (CV
// Studio's _lead_provider_results_to_leads and
// _lead_guess_role_company_from_search_result, cvstudio_lead_enrich.py:
// no AI is paid to read them). Pure functions.

import (
	"html"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
)

// NoCompany is shown, and kept on a lead saved, when a result names no company.
const NoCompany = "Company not named"

// WebFound is an internet result kept: what is stored and shown.
type WebFound struct {
	URL, URLKey, Title, Company, Location, Snippet, Portal string
	Posted                                                 *time.Time
	Relevance                                              int
	Why                                                    []string
}

// Scorer says whether an ad counts and its search relevance (Weigh, for a run).
type Scorer func(ad FinderAd) (relevance int, why []string, keep bool)

// KeepWebHits turns a search's hits into results: direct job ads only, on
// the sites asked for (none: any), each ad once (its address, or one job of
// one company on several sites: the most direct copy is kept), that the
// scorer keeps, best first. regions are where the searches asked for (an ad
// naming no place is taken to be where its search asked: askedPlace).
func KeepWebHits(hits []WebHit, portals, titles, regions []string, score Scorer, now time.Time) []WebFound {
	var out []WebFound
	seen := map[string]bool{}
	jobs := map[string]int{} // a company's job: its index in out
	for _, h := range hits {
		address := strings.TrimSpace(h.URL)
		if !IsDirectAd(address) || IsNonJobContent(address) {
			continue
		}
		key := URLKey(address)
		if key == "" || seen[key] {
			continue
		}
		portal := FinderPortal(&address, nil)
		if len(portals) > 0 && !slices.Contains(portals, portal) {
			continue
		}
		role, company := GuessRoleCompany(h.Title, h.Snippet, titles)
		if c := cleanCompany(h.Company); c != "" {
			company = c // Google Jobs names it
		}
		if company == "" {
			company = companyFromURL(address)
		}
		if role == "" {
			role = squeeze(h.Title)
		}
		if role == "" || isRoleText(company, role) {
			continue
		}
		location := firstNonEmpty(squeeze(h.Location), placeInTitle(h.Title))
		ad := FinderAd{Title: role, Company: company, Location: firstNonEmpty(location, askedPlace(h, regions)), URL: address, Text: h.Snippet, Direct: true, Posted: now}
		posted, known := ParsePosted(h.Published+" "+h.Snippet, now)
		if known {
			ad.Posted, ad.PostedKnown = posted, true
		}
		relevance, why, keep := score(ad)
		if !keep {
			continue
		}
		seen[key] = true
		f := WebFound{URL: head(address, 1000), URLKey: key, Title: head(role, 200), Company: head(firstNonEmpty(company, NoCompany), 200),
			Location: head(location, 200), Snippet: head(squeeze(h.Snippet), 700), Portal: portal, Relevance: relevance, Why: why}
		if known {
			f.Posted = &posted
		}
		job := sameJobKey(f.Company, f.Title)
		if i, ok := jobs[job]; ok && job != "" {
			if directness(f.Portal) < directness(out[i].Portal) {
				out[i] = f // the careers page, or LinkedIn, over another site's copy
			}
			continue
		}
		if job != "" {
			jobs[job] = len(out)
		}
		out = append(out, f)
	}
	slices.SortStableFunc(out, func(a, b WebFound) int { return b.Relevance - a.Relevance })
	return out
}

// titlePlace is the place a result's title gives its job: "Engineer Job in
// Riyadh at Northwind - Jobstreet", "Maju hiring Engineer in Jakarta, Indonesia | LinkedIn".
var titlePlace = regexp.MustCompile(`(?i)\sin\s+([^|–—]+?)(?:\s+at\s|\s+-\s|\s*[|–—]|$)`)

// placeInTitle is that place, when the words after an "in" are a place's and
// no more ("" else): not in "Officer in Charge, Kuala Lumpur" or "Specialist in China Tax".
func placeInTitle(title string) string {
	rest := squeeze(title)
	for m := titlePlace.FindStringSubmatchIndex(rest); m != nil; m = titlePlace.FindStringSubmatchIndex(rest) {
		if place := rest[m[2]:m[3]]; country.IsPlace(place) {
			return place
		}
		rest = rest[m[2]:] // "Engineer in Charge Job in Riyadh"
	}
	return ""
}

// sentenceEnd parts the sentences and labels of a result's words: "Location: Kuala Lumpur. Reports to Singapore."
var sentenceEnd = regexp.MustCompile(`[.!?:]\s+|\s[-–—·]\s|…`)

// askedPlace is where a result that names no place is taken to be: where its
// search asked (the search was for it), unless it is on another country's
// site (my.jobstreet.com, for a search of Saudi Arabia) and neither its
// title nor its words name the country asked for.
func askedPlace(h WebHit, regions []string) string {
	asked := regionOf(h.Query, regions)
	site, code := siteCountry(urlHost(h.URL)), country.Code(asked)
	if site == "" || code == "" || site == code {
		return asked
	}
	names := func(said string) bool { return country.Mentions(said, code) }
	if names(h.Title) || slices.ContainsFunc(sentenceEnd.Split(h.Snippet, -1), names) {
		return asked
	}
	return country.Name(site)
}

var (
	notWord    = regexp.MustCompile(`[^\p{L}\p{N}]+`)
	titleWhere = regexp.MustCompile(`(?i)\s+in\s+[^,|]+$`)
)

// sameJobKey says which results are one job: the company and the job title
// in any case, spacing or punctuation, without the place a title ends with
// ("Finance Manager in Port Klang"); "" when no company is named.
func sameJobKey(company, title string) string {
	norm := func(s string) string { return strings.TrimSpace(notWord.ReplaceAllString(strings.ToLower(s), " ")) }
	c := norm(company)
	if c == "" || company == NoCompany {
		return ""
	}
	return c + "\x00" + norm(titleWhere.ReplaceAllString(title, ""))
}

// directness ranks the copies of one ad: the company's own careers page,
// then LinkedIn, then the other job sites.
func directness(portal string) int {
	switch portal {
	case PortalCompanyCareers:
		return 0
	case PortalLinkedIn:
		return 1
	}
	return 2
}

// SearchScorer weighs a result of a Job leads search (a job title or a
// company, and a place): it counts when some of the words typed are in its
// title or company (more when all are) and the place is the one asked for
// (or none was).
func SearchScorer(query, region string, now time.Time) Scorer {
	words := strings.Fields(strings.ToLower(query))
	return func(ad FinderAd) (int, []string, bool) {
		var place string
		if region != "" {
			if place = Placed(ad, []string{region}); place == "" {
				return 0, nil, false
			}
		}
		relevance, why := 50, []string{"A job ad of its own"}
		blob := strings.ToLower(ad.Title + " " + ad.Company)
		n := 0
		for _, w := range words {
			if strings.Contains(blob, w) {
				n++
			}
		}
		if len(words) > 0 && n == len(words) {
			relevance += 30
			why = append(why, "Has "+squeeze(query))
		} else if n > 0 {
			relevance += 15
			why = append(why, "Has some of "+squeeze(query))
		} else if len(words) > 0 {
			return 0, nil, false // none of the words typed: another job
		}
		if place != "" {
			relevance += 10
			why = append(why, "In "+place)
		}
		if ad.PostedKnown {
			if days := int(now.Sub(ad.Posted).Hours() / 24); days <= 14 {
				relevance += 10
				why = append(why, "Posted in the last 14 days")
			}
		}
		return min(relevance, 100), why, true
	}
}

var (
	atCompany      = regexp.MustCompile(`(?i)(?P<role>[^|–—\-]{3,90})\s+(?:at|@)\s+(?P<company>[^|–—\-.,;]{2,90})`)
	companyHiring  = regexp.MustCompile(`(?i)(?P<company>[^|–—\-.,;]{2,90})\s+(?:is\s+)?hiring\s+(?:a|an|for)?\s*(?P<role>[^|–—\-.;,]{3,90})`)
	titleParts     = regexp.MustCompile(`\s*(?:\||–|—| - )\s*`)
	portalWord     = regexp.MustCompile(`(?i)^(linkedin|jobstreet|indeed|glassdoor|hiredly|foundit|monster|jobsdb|mycareersfuture|kalibrr|serpapi|tavily|jobs?|careers?)$`)
	roleWord       = regexp.MustCompile(`(?i)(engineer|developer|architect|analyst|manager|executive|specialist|consultant|associate|lead|head|director|partner|recruiter|accountant|controller|officer|advisor|designer|marketer|sales|operations|finance|hr|human resources|data|sap|fico|marketing|legal|compliance|risk|procurement|supply chain)`)
	roleNoise      = regexp.MustCompile(`(?i)\b(job|jobs|vacancy|vacancies|career|careers|hiring|apply now)\b`)
	roleInPlace    = regexp.MustCompile(`(?i)\s+\b(?:in|based in|located in)\s+(?:Malaysia|Singapore|Indonesia|Philippines|Brunei|Thailand|Vietnam|APAC|SEA|Kuala Lumpur|KL|Selangor|Penang|Pulau Pinang|Johor|Johor Bahru|Cyberjaya|Putrajaya|Petaling Jaya|Shah Alam|Subang Jaya|Klang|Port Klang|Puchong|Bangsar|Mont Kiara|Bayan Lepas|Ipoh|Perak|Melaka|Malacca|Seremban|Negeri Sembilan|Kedah|Kelantan|Terengganu|Pahang|Kuantan|Sabah|Kota Kinabalu|Sarawak|Kuching|Miri|Labuan|Jakarta|Manila|Bangkok|Ho Chi Minh City|Hanoi)\b.*$`)
	roleIn         = regexp.MustCompile(`(?i)\s+(?:based |located )?in\s+`)
	companyLabel   = regexp.MustCompile(`(?i)(?:company|employer|hiring\s+company)\s*[:：]\s*([^.;|,]{2,80})`)
	joinAs         = regexp.MustCompile(`(?i)join\s+([^.;|,]{2,70})\s+as\s+(?:a|an)?\s*`)
	careersAt      = regexp.MustCompile(`(?i)^(?:careers?|jobs?|work)\s+(?:at|@|with)\s+`)
	companyHiringT = regexp.MustCompile(`(?i)\b(?:is\s+)?hiring\b.*$`)
	trailingIs     = regexp.MustCompile(`(?i)\bis\s*$`)
	companyJobs    = regexp.MustCompile(`(?i)\b(job|jobs|career|careers|vacancy|vacancies|recruitment)\b.*$`)
	companyPortal  = regexp.MustCompile(`(?i)\b(linkedin|jobstreet|indeed|glassdoor|hiredly|foundit|monster|jobsdb|mycareersfuture|kalibrr|serpapi|tavily)\b.*$`)
)

const trimSet = " -|,•:"

func cleanRole(s string) string {
	s = strings.Trim(squeeze(s), trimSet)
	s = strings.Trim(squeeze(roleNoise.ReplaceAllString(s, "")), trimSet)
	s = strings.Trim(roleInPlace.ReplaceAllString(s, ""), trimSet)
	for _, m := range roleIn.FindAllStringIndex(s, -1) {
		if country.IsPlace(s[m[1]:]) { // "Electrical Engineer in Saudi Arabia", "... in Doha, Qatar", not "Officer in Charge, Riyadh"
			s = strings.Trim(s[:m[0]], trimSet)
			break
		}
	}
	return strings.Trim(head(s, 90), trimSet)
}

var notCompany = map[string]bool{"jobs": true, "job": true, "careers": true, "career": true, "malaysia": true, "singapore": true,
	"remote": true, "hiring": true, "linkedin": true, "jobstreet": true, "indeed": true, "search": true, "source": true}

func cleanCompany(s string) string {
	s = strings.Trim(careersAt.ReplaceAllString(squeeze(s), ""), trimSet) // "Careers at Maju"
	for _, re := range []*regexp.Regexp{companyHiringT, trailingIs, companyJobs, companyPortal} {
		s = strings.Trim(re.ReplaceAllString(s, ""), trimSet)
	}
	words := strings.Fields(s)
	if n := len(words); n >= 2 && n%2 == 0 && strings.EqualFold(strings.Join(words[:n/2], " "), strings.Join(words[n/2:], " ")) {
		words = words[:n/2] // "Maybank Maybank"
	}
	if len(words) >= 2 && strings.EqualFold(words[0], words[1]) {
		words = words[1:]
	}
	s = strings.Trim(head(strings.Join(words, " "), 90), trimSet)
	if len(s) < 2 || notCompany[strings.ToLower(s)] {
		return ""
	}
	return s
}

func looksRole(s string, titles []string) bool {
	if strings.TrimSpace(s) == "" {
		return false
	}
	for _, t := range titles {
		if t != "" && strings.Contains(strings.ToLower(s), strings.ToLower(t)) {
			return true
		}
	}
	return roleWord.MatchString(s)
}

// GuessRoleCompany reads the job and the company from a result's title and
// words: "Data Engineer at Maybank", "Axiata is hiring a Data Engineer",
// "Senior Data Engineer - Maybank - LinkedIn", "Data Engineer | Grab".
func GuessRoleCompany(title, snippet string, titles []string) (role, company string) {
	title, snippet = squeeze(title), squeeze(snippet)
	try := func(texts ...string) bool {
		for _, re := range []*regexp.Regexp{atCompany, companyHiring} {
			for _, text := range texts {
				if m := re.FindStringSubmatch(text); m != nil {
					r, c := cleanRole(m[re.SubexpIndex("role")]), cleanCompany(m[re.SubexpIndex("company")])
					if r != "" && c != "" {
						role, company = r, c
						return true
					}
				}
			}
		}
		return false
	}
	if !try(snippet, title) && !try(squeeze(title+" "+snippet)) && title != "" {
		var parts []string
		for _, p := range titleParts.Split(title, -1) {
			if p = strings.Trim(p, trimSet); p != "" && !portalWord.MatchString(p) {
				parts = append(parts, p)
			}
		}
		if len(parts) >= 2 {
			first, second := parts[0], parts[1]
			if looksRole(second, titles) && !looksRole(first, titles) {
				role, company = cleanRole(second), cleanCompany(first)
			} else {
				role, company = cleanRole(first), cleanCompany(second)
			}
		}
	}
	if company == "" {
		for _, re := range []*regexp.Regexp{companyLabel, joinAs} {
			if m := re.FindStringSubmatch(snippet); m != nil {
				if company = cleanCompany(m[1]); company != "" {
					break
				}
			}
		}
	}
	if role == "" {
		hay := strings.ToLower(title + " " + snippet)
		for _, t := range titles {
			if t != "" && strings.Contains(hay, strings.ToLower(t)) {
				role = t
				break
			}
		}
	}
	if role == "" && title != "" {
		role = cleanRole(titleParts.Split(title, 2)[0])
	}
	return cleanRole(role), company
}

var jobHosts = []string{"linkedin", "jobstreet", "indeed", "glassdoor", "foundit", "monster", "hiredly", "jobsdb", "mycareersfuture", "kalibrr", "google"}

// companyFromURL is a careers page's company, from its address
// ("careers.maju.com.my" is Maju); none for a job site or a tracking system.
func companyFromURL(address string) string {
	u, err := url.Parse(address)
	if err != nil || u.Hostname() == "" {
		return ""
	}
	host := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	if slices.ContainsFunc(jobHosts, func(j string) bool { return strings.Contains(host, j) }) {
		return ""
	}
	parts := strings.Split(host, ".")
	base := parts[0]
	if n := len(parts); n >= 3 && slices.Contains([]string{"com", "co", "net", "org"}, parts[n-2]) {
		base = parts[n-3]
	} else if n >= 2 {
		base = parts[n-2]
	}
	base = strings.TrimSpace(strings.NewReplacer("-", " ", "_", " ").Replace(base))
	if base == "" || slices.Contains([]string{"jobs", "careers", "workdayjobs", "myworkdayjobs", "greenhouse", "lever", "ashbyhq", "smartrecruiters"}, base) {
		return ""
	}
	return strings.ToUpper(base[:1]) + base[1:]
}

var genericRoleWords = map[string]bool{"senior": true, "junior": true, "lead": true, "manager": true, "head": true, "director": true,
	"executive": true, "specialist": true, "analyst": true, "consultant": true, "engineer": true, "developer": true, "officer": true,
	"assistant": true, "associate": true, "principal": true, "staff": true, "job": true, "jobs": true, "intern": true}

// isRoleText: the "company" read is the job title itself (or only words of
// one), not an employer. "SAP" in "SAP Consultant" is an employer.
func isRoleText(company, role string) bool {
	c, r := strings.ToLower(squeeze(company)), strings.ToLower(squeeze(role))
	if c == "" || r == "" {
		return false
	}
	if c == r {
		return true
	}
	for _, w := range strings.Fields(c) {
		if !genericRoleWords[w] {
			return false
		}
	}
	return true
}

var (
	isoDate      = regexp.MustCompile(`(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})`)
	dayFirstDate = regexp.MustCompile(`\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b`)
	agoDays      = regexp.MustCompile(`(\d+)\s*(days?|d)\s*ago`)
	agoWeeks     = regexp.MustCompile(`(\d+)\s*(weeks?|w)\s*ago`)
	agoMonths    = regexp.MustCompile(`(\d+)\s*(months?|mo)\s*ago`)
	namedDate    = regexp.MustCompile(`(?i)\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b`)
)

// ParsePosted reads when an ad was posted from a provider's date or words
// ("2026-12-01", "3 days ago", "Posted today", "Dec 3, 2026"); false when
// they say nothing of it.
func ParsePosted(raw string, now time.Time) (time.Time, bool) {
	s := strings.ToLower(strings.TrimSpace(raw))
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	date := func(y, m, d string) (time.Time, bool) {
		yy, _ := strconv.Atoi(y)
		mm, _ := strconv.Atoi(m)
		dd, _ := strconv.Atoi(d)
		t := time.Date(yy, time.Month(mm), dd, 0, 0, 0, 0, time.UTC)
		if mm < 1 || mm > 12 || dd < 1 || t.Day() != dd || t.After(today) {
			return time.Time{}, false
		}
		return t, true
	}
	ago := func(re *regexp.Regexp, days int) (time.Time, bool) {
		if m := re.FindStringSubmatch(s); m != nil {
			n, _ := strconv.Atoi(m[1])
			return today.AddDate(0, 0, -n*days), true
		}
		return time.Time{}, false
	}
	if m := isoDate.FindStringSubmatch(s); m != nil {
		if t, ok := date(m[1], m[2], m[3]); ok {
			return t, true
		}
	}
	if m := dayFirstDate.FindStringSubmatch(s); m != nil {
		if t, ok := date(m[3], m[2], m[1]); ok {
			return t, true
		}
	}
	if m := namedDate.FindStringSubmatch(s); m != nil {
		if t, err := time.Parse("Jan 2 2006", strings.ToUpper(m[1][:1])+m[1][1:3]+" "+m[2]+" "+m[3]); err == nil && !t.After(today) {
			return t, true
		}
	}
	for _, w := range []string{"today", "just posted", "few hours", "hour ago", "hours ago", "moments ago"} {
		if strings.Contains(s, w) {
			return today, true
		}
	}
	if strings.Contains(s, "yesterday") {
		return today.AddDate(0, 0, -1), true
	}
	for i, re := range []*regexp.Regexp{agoDays, agoWeeks, agoMonths} {
		if t, ok := ago(re, []int{1, 7, 30}[i]); ok {
			return t, true
		}
	}
	return time.Time{}, false
}

func htmlUnescape(s string) string { return html.UnescapeString(s) }
