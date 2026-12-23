package leads

// Lead finder: how big a run is, and the web searches it would make once an
// internet search provider is chosen (CV Studio's _lead_search_provider_queries
// and its budget, cvstudio_lead_search.py). Pure functions.

import (
	"slices"
	"strings"
)

// Run depths.
const (
	DepthQuick    = "quick"
	DepthStandard = "standard"
	DepthThorough = "thorough"
)

// ResultLimit is how many results a run keeps at a depth.
func ResultLimit(depth string) int {
	switch depth {
	case DepthQuick:
		return 20
	case DepthThorough:
		return 60
	}
	return 40
}

// QueryBudget is how many web searches a run may make: its depth's (5, 8 or
// 12), or one per site asked for when that is more (each site gets its first
// search), never more than 12 sites.
func QueryBudget(depth string, portals int) int {
	budget := map[string]int{DepthQuick: 5, DepthStandard: 8, DepthThorough: 12}[depth]
	if budget == 0 {
		budget = 8
	}
	return max(budget, min(portals, 12))
}

// filterTerms are the words the filters add to a web search; excluded words
// and companies come as "-word" (spaces as hyphens).
func filterTerms(f FinderFilters) (include, exclude string) {
	in := slices.Clone(f.MustHave[:min(len(f.MustHave), 6)])
	for _, w := range []string{levelLabel[f.Seniority], workSetupLabel[f.WorkSetup], employmentLabel[f.Employment]} {
		if w != "" {
			in = append(in, w)
		}
	}
	in = append(in, f.IncludeCompanies[:min(len(f.IncludeCompanies), 6)]...)
	var out []string
	for _, w := range slices.Concat(f.Exclude[:min(len(f.Exclude), 8)], f.ExcludeCompanies[:min(len(f.ExcludeCompanies), 6)]) {
		if w = strings.TrimSpace(w); w != "" {
			out = append(out, "-"+strings.Join(strings.Fields(w), "-"))
		}
	}
	return strings.Join(in[:min(len(in), 12)], " "), strings.Join(out, " ")
}

var (
	levelLabel      = map[string]string{"entry": "Fresh Graduate / Entry Level", "junior": "Junior / Executive", "senior": "Senior / Specialist", "lead": "Lead / Manager", "head": "Head / Director / VP"}
	workSetupLabel  = map[string]string{"onsite": "On-site", "hybrid": "Hybrid", "remote": "Remote"}
	employmentLabel = map[string]string{"permanent": "Permanent", "contract": "Contract", "internship": "Internship / Graduate", "part_time": "Part-time"}
)

// WebQueries are the web searches for a run, at most budget: every site
// asked for with the role in the first region, then in the other regions (so
// a second country asked for is searched too), then the other titles (up to
// 4 titles and 3 regions), as `<site hint> "<title>" <region> job <filter
// words>`.
func WebQueries(portals, titles, regions []string, role string, f FinderFilters, budget int) []string {
	ts := []string{}
	if r := strings.TrimSpace(role); r != "" {
		ts = append(ts, r)
	}
	for _, t := range titles {
		if t = strings.TrimSpace(t); t != "" && !containsFold(ts, t) {
			ts = append(ts, t)
		}
	}
	ts = ts[:min(len(ts), 4)]
	if len(ts) == 0 {
		ts = []string{"job"}
	}
	rs := []string{}
	for _, r := range regions {
		if r = strings.TrimSpace(r); r != "" {
			rs = append(rs, r)
		}
	}
	rs = rs[:min(len(rs), 3)]
	if len(rs) == 0 {
		rs = []string{""}
	}
	ps := portals[:min(len(portals), 12)]
	if len(ps) == 0 {
		ps = []string{PortalOther}
	}
	include, exclude := filterTerms(f)
	var out []string
	for _, t := range ts {
		for _, r := range rs {
			for _, p := range ps {
				q := strings.Join(strings.Fields(PortalSearchHint(p)+` "`+t+`" `+r+" job "+include+" "+exclude), " ")
				if !containsFold(out, q) {
					out = append(out, q)
				}
				if len(out) >= budget {
					return out
				}
			}
		}
	}
	return out
}
