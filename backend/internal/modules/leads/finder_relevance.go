package leads

// Lead finder: whether an ad counts for a run, and its search relevance - how
// well the ad's title, place, date and words match what was looked for, with
// what counted in words. It is not a reading of the CV against the ad (CV
// Studio's "Job fit %" for search results was a fixed 68-86 too; this one says
// what it is).

import (
	"fmt"
	"strings"
	"time"
)

// FinderAd is an ad as Lead finder weighs it.
type FinderAd struct {
	Title, Company, Location, URL, Text string
	Direct                              bool      // one ad of its own (a source's opening, or a direct ad address)
	Posted                              time.Time // when posted, else when first seen
	PostedKnown                         bool
}

// FinderAsk is what a run looks for.
type FinderAsk struct {
	Role    string
	Titles  []string
	Regions []string
	Filters FinderFilters
}

// Weigh says whether an ad counts for a run (keep), its search relevance
// (0-100) and why. An ad counts when its title is in the kind of work looked
// for, it is in a region asked for, no filter rules it out, and it is recent
// enough.
func Weigh(ad FinderAd, ask FinderAsk, now time.Time) (relevance int, why []string, keep bool) {
	title := strings.ToLower(ad.Title)
	if !MatchesTitles(ad.Title, ask.Titles) {
		return 0, nil, false
	}
	place := Placed(strings.Join([]string{ad.Location, ad.Title, ad.URL, head(ad.Text, 600)}, " \n "), ask.Regions)
	if place == "" {
		return 0, nil, false
	}
	whole := strings.Join([]string{ad.Title, ad.Company, ad.Location, ad.Text}, "\n")
	if ask.Filters.ruledOut(whole) != "" {
		return 0, nil, false
	}
	days := int(now.Sub(ad.Posted).Hours() / 24)
	if ask.Filters.PostedWithinDays > 0 && days > ask.Filters.PostedWithinDays {
		return 0, nil, false
	}

	role := strings.ToLower(strings.TrimSpace(ask.Role))
	switch {
	case role != "" && strings.Contains(title, role):
		relevance, why = 50, append(why, "Title matches "+ask.Role)
	case titleAngleIn(title, ask.Titles) != "":
		relevance, why = 42, append(why, "Title matches "+titleAngleIn(title, ask.Titles))
	default:
		relevance, why = 30, append(why, "Title is in the same kind of work")
	}
	if ad.Direct {
		relevance += 10
		why = append(why, "A job ad of its own")
	}
	switch place {
	case "remote":
		relevance += 5
		why = append(why, "Remote, open to the region")
	case "APAC", "anywhere":
		relevance += 5
	default:
		relevance += 10
		why = append(why, "In "+place)
	}
	seen := "Posted"
	if !ad.PostedKnown {
		seen = "First seen"
	}
	switch {
	case days <= 0:
		relevance += 10
		why = append(why, seen+" today")
	case days == 1:
		relevance += 10
		why = append(why, seen+" yesterday")
	case days <= 7:
		relevance += 10
		why = append(why, fmt.Sprintf("%s %d days ago", seen, days))
	case days <= 14:
		relevance += 7
		why = append(why, fmt.Sprintf("%s %d days ago", seen, days))
	case days <= 30:
		relevance += 4
		why = append(why, fmt.Sprintf("%s %d days ago", seen, days))
	}
	f := ask.Filters
	if words := found(whole, f.MustHave); len(words) > 0 {
		relevance += min(15, 5*len(words))
		why = append(why, "Has "+strings.Join(words, ", "))
	}
	if f.Seniority != "" && len(found(ad.Title, levelWords[f.Seniority])) > 0 {
		relevance += 5
		why = append(why, "At the level asked for")
	}
	if f.WorkSetup != "" && len(found(whole, workSetupWords[f.WorkSetup])) > 0 {
		relevance += 3
		why = append(why, "Work setup as asked")
	}
	if f.Employment != "" && len(found(whole, employmentWords[f.Employment])) > 0 {
		relevance += 3
		why = append(why, "Employment type as asked")
	}
	if words := found(ad.Company+"\n"+ad.Text, f.IncludeCompanies); len(words) > 0 {
		relevance += 5
		why = append(why, "Preferred: "+strings.Join(words, ", "))
	}
	return min(relevance, 100), why, true
}

// titleAngleIn is the first title looked for that a job's title has ("" none).
func titleAngleIn(title string, titles []string) string {
	for _, t := range titles {
		if l := strings.ToLower(t); len(l) >= 4 && strings.Contains(title, l) {
			return t
		}
	}
	return ""
}
