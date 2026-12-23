package leads

// Lead finder: which ads count. The countries and regions asked for (a job
// counts there, or remote when it is open to that region), the role family
// (an ad in another kind of work is left out), the named filters, and a fair
// share of results per site. CV Studio's rules (cvstudio_lead_match.py,
// cvstudio_lead_enrich.py _lead_clean_job_filters, _lead_apply_basic_job_filters,
// _lead_balance_source_leads), as pure functions.

import (
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
)

// countryAliases are the words that place a job in a country (CV Studio's);
// any other country is known by its names and main cities (inCountry).
var countryAliases = map[string][]string{
	"malaysia": {"malaysia", "my", "kuala lumpur", "kl", "selangor", "penang", "pulau pinang", "johor", "cyberjaya", "putrajaya",
		"petaling jaya", "shah alam", "labuan", "kedah", "kelantan", "melaka", "malacca", "negeri sembilan", "pahang", "perak",
		"perlis", "sabah", "sarawak", "terengganu", "johor bahru", "iskandar puteri", "alor setar", "sungai petani", "kota bharu",
		"seremban", "nilai", "kuantan", "george town", "georgetown", "butterworth", "bayan lepas", "ipoh", "kangar", "kota kinabalu",
		"sandakan", "tawau", "kuching", "miri", "sibu", "bintulu", "subang jaya", "klang", "kajang", "bangi", "kulim"},
	"singapore":   {"singapore", "sg"},
	"indonesia":   {"indonesia", "id", "jakarta", "surabaya", "bandung"},
	"philippines": {"philippines", "ph", "manila", "makati", "taguig", "cebu"},
	"brunei":      {"brunei", "bn", "bandar seri begawan"},
	"thailand":    {"thailand", "thai", "bangkok", "th"},
	"vietnam":     {"vietnam", "viet nam", "ho chi minh", "hanoi", "vn"},
	"poland":      {"poland", "pl", "warsaw", "krakow", "wroclaw", "poznan", "gdansk"},
	"nigeria":     {"nigeria", "ng", "lagos", "abuja", "ikeja"},
	"austria":     {"austria", "at", "vienna", "wien", "graz", "linz", "salzburg"},
}

// apacPlaces place a job in Asia-Pacific beyond the countries above, as
// whole words ("india" is not in "Indianapolis"): CV Studio narrowed its web
// search to the region, but HyPlug weighs its own leads, which come from
// boards all over the world.
var apacPlaces = []string{"hong kong", "hk", "japan", "tokyo", "osaka", "india", "bengaluru", "bangalore", "mumbai", "delhi",
	"hyderabad", "pune", "chennai", "gurugram", "gurgaon", "noida", "china", "shanghai", "beijing", "shenzhen", "guangzhou",
	"australia", "sydney", "melbourne", "brisbane", "perth", "korea", "seoul", "taiwan", "taipei", "new zealand", "auckland",
	"wellington", "cambodia", "phnom penh", "myanmar", "yangon", "laos", "vientiane", "macau", "sri lanka", "colombo",
	"bangladesh", "dhaka", "pakistan", "karachi", "lahore", "nepal", "kathmandu"}

var (
	remoteWords     = []string{"remote", "work from home", "wfh", "work-from-home", "hybrid"}
	apacWords       = []string{"apac", "asia pacific", "southeast asia", "south east asia", "sea", "asean", "regional"}
	apacRegions     = []string{"apac", "asia pacific", "southeast asia", "south east asia", "sea", "asean"}
	apacRemoteNames = []string{"malaysia", "singapore", "indonesia", "philippines", "brunei", "thailand", "vietnam",
		"apac", "asia pacific", "southeast asia", "south east asia", "sea", "asean"}
	// The other countries a remote job "open to APAC" is open to.
	apacCodes = strings.Fields("AU BD CN HK IN JP KH KR LA LK MM MO NP NZ PK TW")
)

// HasAPAC reports whether the regions asked for include the whole of
// Asia-Pacific.
func HasAPAC(regions []string) bool {
	return slices.ContainsFunc(regions, isAPAC)
}

func isAPAC(region string) bool {
	return slices.Contains(apacRegions, strings.ToLower(strings.TrimSpace(region)))
}

func regionAliases(regions []string) []string {
	var out []string
	for _, r := range regions {
		r = strings.ToLower(strings.TrimSpace(r))
		if r == "" {
			continue
		}
		for _, a := range append([]string{r}, countryAliases[r]...) {
			if !slices.Contains(out, a) {
				out = append(out, a)
			}
		}
	}
	return out
}

// apacAliases are the words that place a job in Asia-Pacific: the region's
// own names, and its South-East Asian countries and their places (the rest
// of the region is apacPlaces).
func apacAliases() []string {
	out := slices.Clone(apacRegions)
	for _, c := range apacRemoteNames {
		out = append(out, countryAliases[c]...)
	}
	return out
}

// hasAlias: short names (MY, SG, KL) only as words, since "my" is in
// "mycareersfuture"; longer ones anywhere.
func hasAlias(blob, alias string) bool {
	if len(alias) <= 3 {
		return hasWord(blob, alias)
	}
	return strings.Contains(blob, alias)
}

// Placed says where a job counts for the regions asked for: "" when it does
// not; else the region named (or "APAC", or "remote" for a remote job open
// to the region). The place is read from the job's location, or its ad's
// host (jobs.example.com.my) when the location does not say, and
// from its title by full names only: short codes such as ID or AT are
// everyday words in ad text ("Job ID", "?id=", "at"), and an ad naming "our
// Singapore HQ" is not a job there. The ad's text counts only for whether a
// remote job is open to the region.
func Placed(ad FinderAd, regions []string) string {
	host := urlHost(ad.URL)
	if country.Says(ad.Location) {
		host = "" // "Riyadh, Saudi Arabia" on my.jobstreet.com is not in Malaysia
	}
	typed := strings.ToLower(ad.Location + " \n " + host) // where a city or region typed in is looked for
	where := typed                                        // where CV Studio's countries and APAC are
	if state := country.State(ad.Location); state == "US" || state == "CA" {
		where = "" // "Vienna, VA", "Melbourne, FL": not in Austria, nor in APAC
	}
	title := strings.ToLower(ad.Title)
	in := func(where string, aliases []string) bool {
		return slices.ContainsFunc(aliases, func(a string) bool {
			return hasAlias(where, a) || len(a) > 3 && strings.Contains(title, a)
		})
	}
	var countries []string
	for _, r := range regions {
		if isAPAC(r) || strings.TrimSpace(r) == "" {
			continue
		}
		countries = append(countries, r)
		said := where
		if country.Code(r) == "" {
			said = typed
		}
		if (cvStudios(r) && in(said, regionAliases([]string{r}))) || inCountry(ad, host, r) {
			return strings.TrimSpace(r)
		}
	}
	apac := HasAPAC(regions)
	if apac && (in(where, apacAliases()) || hasAnyWord(where, apacPlaces) || hasAnyWord(title, apacPlaces)) {
		return "APAC"
	}
	if !apac && len(countries) == 0 {
		return "anywhere"
	}
	about := strings.ToLower(strings.Join([]string{ad.Location, host, ad.Title, head(ad.Text, 600)}, " \n "))
	remote := slices.ContainsFunc(remoteWords, func(w string) bool { return strings.Contains(about, w) })
	openToRegion := apac || slices.ContainsFunc(countries, func(r string) bool {
		return slices.Contains(apacRemoteNames, strings.ToLower(strings.TrimSpace(r))) || slices.Contains(apacCodes, country.Code(r))
	})
	countryNamed := slices.ContainsFunc(countries, func(r string) bool {
		if !cvStudios(r) {
			return country.Mentions(strings.Join([]string{ad.Location, ad.Title, head(ad.Text, 600)}, "\n"), country.Code(r))
		}
		return slices.ContainsFunc(regionAliases([]string{r}), func(a string) bool { return len(a) > 3 && strings.Contains(about, a) })
	})
	regionNamed := openToRegion && slices.ContainsFunc(apacWords, func(w string) bool { return hasAlias(about, w) })
	if remote && (countryNamed || regionNamed) {
		return "remote"
	}
	return ""
}

// cvStudios reports whether a region is placed by CV Studio's words
// (regionAliases): one of its countries, or a city or region typed in. Any
// other country is placed as inCountry says: its name inside a word ("oman"
// in "Romania") or a code that is a word or a US state ("CA") is not it.
func cvStudios(region string) bool {
	return country.Code(region) == "" || countryAliases[strings.ToLower(strings.TrimSpace(region))] != nil
}

// inCountry reports whether an ad is in the country a region names: its
// location or its title says so (by the country's name or one of its main
// cities), or its host is that country's (sa.linkedin.com, .com.sa); host is
// "" when the location says where the job is.
func inCountry(ad FinderAd, host, region string) bool {
	code := country.Code(region)
	return code != "" && (country.In(ad.Location, code) || country.Mentions(ad.Title, code) || siteCountry(host) == code)
}

// boardOfCountry is a job site's own address for a country ("sa.linkedin.com").
var boardOfCountry = regexp.MustCompile(`^([a-z]{2})\.(?:linkedin|indeed|jobstreet|jobsdb|glassdoor|talent|jooble)\.`)

// anyonesDomain are countries' domains that anyone in the world uses.
var anyonesDomain = strings.Fields("ag ai am bz cc cd cl co fm gg gl io is la li ly me ms mu nu pm pw re sc sh so st tk to tv vc ws")

// siteCountry is the country a host belongs to ("" when it does not say): a
// job site's own host for it, or its domain.
func siteCountry(host string) string {
	host = strings.ToLower(host)
	if m := boardOfCountry.FindStringSubmatch(host); m != nil {
		return country.Code(m[1])
	}
	domain := host[strings.LastIndex(host, ".")+1:]
	if len(domain) != 2 || slices.Contains(anyonesDomain, domain) {
		return ""
	}
	return country.Code(domain)
}

// urlHost is the host of an ad's address ("" when it has none).
func urlHost(raw string) string {
	if u, err := url.Parse(strings.TrimSpace(raw)); err == nil {
		return u.Hostname()
	}
	return ""
}

var genericTitles = []string{"executive", "senior executive", "specialist", "senior specialist", "analyst", "senior analyst",
	"associate", "consultant", "manager", "senior manager", "assistant manager", "lead"}

// titleStopWords are not a kind of work on their own: CV Studio's levels and
// job words, and (HyPlug's addition) words many kinds of work share, so a
// Data Engineer's "Business Intelligence Analyst" does not bring in an "HR
// Business Partner".
var titleStopWords = []string{"senior", "junior", "lead", "manager", "head", "director", "executive", "specialist", "analyst",
	"consultant", "engineer", "developer", "officer", "assistant", "associate", "principal", "staff", "job", "jobs",
	"business", "project", "management", "operations", "support", "services", "service", "development", "technical",
	"general", "team", "global", "regional", "and", "the"}

var (
	titleToken    = regexp.MustCompile(`[a-z][a-z0-9+#.]{2,}`)
	listSeparator = regexp.MustCompile(`[,;\n]+`)
)

// MatchesTitles reports whether a job's title (and what else describes it)
// is in the same kind of work as the titles looked for: one of them in it,
// or one of their own words (not a level or "manager"). It is not a skills
// check: only jobs in an unrelated role family are left out.
func MatchesTitles(text string, titles []string) bool {
	hay := strings.ToLower(text)
	var specific []string
	for _, t := range titles {
		if t = strings.ToLower(strings.TrimSpace(t)); t != "" && !slices.Contains(genericTitles, t) {
			specific = append(specific, t)
		}
	}
	if len(specific) == 0 {
		return true
	}
	specific = specific[:min(len(specific), 24)]
	if slices.ContainsFunc(specific, func(t string) bool { return len(t) >= 4 && strings.Contains(hay, t) }) {
		return true
	}
	var tokens []string
	for _, t := range specific {
		for _, w := range titleToken.FindAllString(t, -1) {
			if !slices.Contains(titleStopWords, w) && !slices.Contains(tokens, w) {
				tokens = append(tokens, w)
			}
		}
	}
	return len(tokens) == 0 || hasAnyWord(hay, tokens)
}

// FinderFilters are the named filters of a Lead finder run.
type FinderFilters struct {
	MustHave, Exclude                  []string
	Seniority, WorkSetup, Employment   string
	PostedWithinDays                   int
	IncludeCompanies, ExcludeCompanies []string
}

// SplitList is a list typed with commas, semicolons or lines: tidied, each
// once (ignoring case), at most limit.
func SplitList(raw string, limit int) []string {
	var out []string
	for _, part := range listSeparator.Split(raw, -1) {
		if part = squeeze(part); part != "" && !containsFold(out, part) {
			out = append(out, part)
			if len(out) == limit {
				break
			}
		}
	}
	return out
}

// The words that show each filter's choice in an ad.
var (
	levelWords = map[string][]string{
		"entry":  {"fresh graduate", "graduate", "entry level", "entry-level", "intern", "trainee"},
		"junior": {"junior", "executive", "associate", "assistant"},
		"senior": {"senior", "specialist", "sr"},
		"lead":   {"lead", "manager", "supervisor"},
		"head":   {"head", "director", "vp", "vice president", "chief"},
	}
	workSetupWords = map[string][]string{
		"onsite": {"on-site", "onsite", "on site", "in office"},
		"hybrid": {"hybrid"},
		"remote": {"remote", "work from home", "wfh"},
	}
	employmentWords = map[string][]string{
		"permanent":  {"permanent", "full-time", "full time"},
		"contract":   {"contract", "contractor", "fixed term", "fixed-term", "temporary"},
		"internship": {"internship", "intern", "graduate programme", "graduate program"},
		"part_time":  {"part-time", "part time"},
	}
)

// ruledOut says why an ad is left out by the filters ("" when it is not): a
// word to exclude, as a whole word, in its title, company, place or the start
// of its text ("intern" does not rule out "International", and a word deep in
// the ad does not rule it out: CV Studio's "safe hard filters only"), or a
// company to exclude in its company's name.
func (f FinderFilters) ruledOut(ad FinderAd) string {
	short := strings.ToLower(strings.Join([]string{ad.Title, ad.Company, ad.Location, head(ad.Text, 600)}, "\n"))
	company := strings.ToLower(ad.Company)
	for _, w := range f.Exclude {
		if w = strings.ToLower(strings.TrimSpace(w)); w != "" && hasWord(short, w) {
			return w
		}
	}
	for _, c := range f.ExcludeCompanies {
		if c = strings.ToLower(strings.TrimSpace(c)); c != "" && hasWord(company, c) {
			return c
		}
	}
	return ""
}

// found are the words of a list in text.
func found(text string, words []string) []string {
	blob := strings.ToLower(text)
	var out []string
	for _, w := range words {
		if hasAny(blob, []string{w}) {
			out = append(out, w)
		}
	}
	return out
}

// BalancePortals takes one result per site in turn (in the order the sites
// were asked for, then any other), so one busy site does not crowd out the
// rest; items keep their order within a site. At most limit.
func BalancePortals[T any](items []T, portalOf func(T) string, portals []string, limit int) []T {
	groups := map[string][]T{}
	var order []string
	for _, it := range items {
		p := portalOf(it)
		if _, ok := groups[p]; !ok {
			order = append(order, p)
		}
		groups[p] = append(groups[p], it)
	}
	slices.SortStableFunc(order, func(a, b string) int { return rankOf(portals, a) - rankOf(portals, b) })
	var out []T
	for len(out) < limit && len(order) > 0 {
		var left []string
		for _, p := range order {
			if len(out) == limit {
				break
			}
			out = append(out, groups[p][0])
			if groups[p] = groups[p][1:]; len(groups[p]) > 0 {
				left = append(left, p)
			}
		}
		order = left
	}
	return out
}

func rankOf(list []string, s string) int {
	if i := slices.Index(list, s); i >= 0 {
		return i
	}
	return len(list)
}
