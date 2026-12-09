package leads

// Lead finder: which ads count. The countries and regions asked for (a job
// counts there, or remote when it is open to that region), the role family
// (an ad in another kind of work is left out), the named filters, and a fair
// share of results per site. CV Studio's rules (cvstudio_lead_match.py,
// cvstudio_lead_enrich.py _lead_clean_job_filters, _lead_apply_basic_job_filters,
// _lead_balance_source_leads), as pure functions.

import (
	"regexp"
	"slices"
	"strings"
)

// countryAliases are the words that place a job in a country (CV Studio's).
var countryAliases = map[string][]string{
	"malaysia":    {"malaysia", "my", "kuala lumpur", "kl", "selangor", "penang", "johor", "cyberjaya", "putrajaya", "petaling jaya", "shah alam"},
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

var (
	remoteWords     = []string{"remote", "work from home", "wfh", "work-from-home", "hybrid"}
	apacWords       = []string{"apac", "asia pacific", "southeast asia", "south east asia", "sea", "asean", "regional"}
	apacRegions     = []string{"apac", "asia pacific", "southeast asia", "south east asia", "sea", "asean"}
	apacRemoteNames = []string{"malaysia", "singapore", "indonesia", "philippines", "brunei", "thailand", "vietnam",
		"apac", "asia pacific", "southeast asia", "south east asia", "sea", "asean"}
)

// HasAPAC reports whether the regions asked for include the whole of
// Asia-Pacific (then any place counts).
func HasAPAC(regions []string) bool {
	return slices.ContainsFunc(regions, func(r string) bool { return slices.Contains(apacRegions, strings.ToLower(strings.TrimSpace(r))) })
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
// to the region).
func Placed(text string, regions []string) string {
	if HasAPAC(regions) {
		return "APAC"
	}
	blob := strings.ToLower(text)
	for _, r := range regions {
		for _, a := range regionAliases([]string{r}) {
			if hasAlias(blob, a) {
				return strings.TrimSpace(r)
			}
		}
	}
	if len(regionAliases(regions)) == 0 {
		return "anywhere"
	}
	remote := slices.ContainsFunc(remoteWords, func(w string) bool { return strings.Contains(blob, w) })
	openToRegion := slices.ContainsFunc(regions, func(r string) bool { return slices.Contains(apacRemoteNames, strings.ToLower(strings.TrimSpace(r))) })
	if remote && openToRegion && slices.ContainsFunc(apacWords, func(w string) bool { return hasAlias(blob, w) }) {
		return "remote"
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
// word or company to exclude in it.
func (f FinderFilters) ruledOut(text string) string {
	blob := strings.ToLower(text)
	for _, w := range append(slices.Clone(f.Exclude), f.ExcludeCompanies...) {
		if w = strings.ToLower(w); w != "" && strings.Contains(blob, w) {
			return w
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
