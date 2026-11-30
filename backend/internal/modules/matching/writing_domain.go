package matching

// Say who you want (1.70.0): the AI writes a candidate search from what a
// recruiter said. These are its rules, without the database: the salary cap
// HyPlug reads itself (amounts of money never reach the AI), the company's
// own lists the AI may choose from, and the search kept to what it takes.

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// The most choices of each list sent to the AI, and the longest a choice may be.
const (
	writingOptionsMax = 500
	writingSaidMax    = 2000
)

// capSaid is a salary cap said: a word that caps it, then an amount ("under
// RM 8k", "budget 9,500", "max SGD 6000", "up to 120k a year").
var capSaid = regexp.MustCompile(`(?i)\b(?:under|below|less\s+than|lower\s+than|max(?:imum)?|up\s*to|not\s+more\s+than|no\s+more\s+than|within|budget(?:\s+(?:of|is|around|about|roughly))*|cap(?:ped)?\s+at)\s*:?\s*` +
	`(RM|MYR|SGD|S\$|USD|US\$|\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand)?\b` +
	`(\s*(?:a|per|/)\s*(?:year|yr|annum)|\s*p\.?\s?a\.?|\s+annual(?:ly)?)?`)

// SalaryCapFrom is the expected salary cap said, per month (a yearly one
// divided by 12), or nil when none was said. An amount below 1,000 is not a
// salary ("within 2 weeks", "max 5 years").
func SalaryCapFrom(said string) *api.SalaryCap {
	m := capSaid.FindStringSubmatch(said)
	if m == nil {
		return nil
	}
	n, err := strconv.ParseFloat(strings.ReplaceAll(m[2], ",", ""), 64)
	if err != nil {
		return nil
	}
	if m[3] != "" {
		n *= 1000
	}
	if m[4] != "" {
		n /= 12
	}
	if n < 1000 || n > 1e9 {
		return nil
	}
	currency := "MYR"
	switch strings.ToUpper(m[1]) {
	case "SGD", "S$":
		currency = "SGD"
	case "USD", "US$", "$":
		currency = "USD"
	}
	return &api.SalaryCap{Amount: strconv.FormatInt(int64(math.Round(n)), 10), Currency: currency}
}

// cleanChoices is a list of choices trimmed, each once, the longest left out.
func cleanChoices(in *[]string, longest int) []string {
	if in == nil {
		return []string{}
	}
	seen := map[string]bool{}
	out := []string{}
	for _, c := range *in {
		c = strings.Join(strings.Fields(c), " ")
		k := strings.ToLower(c)
		if c == "" || seen[k] || utf8.RuneCountInString(c) > longest {
			continue
		}
		seen[k] = true
		if out = append(out, c); len(out) == writingOptionsMax {
			break
		}
	}
	return out
}

// CleanWritingOptions is the company's lists as the AI is given them.
func CleanWritingOptions(o *api.SearchWritingOptions) api.SearchWritingOptions {
	if o == nil {
		o = &api.SearchWritingOptions{}
	}
	spec, skills := cleanChoices(o.Specialization, 100), cleanChoices(o.Skills, 60)
	certs, industry := cleanChoices(o.Certifications, 100), cleanChoices(o.Industry, 100)
	return api.SearchWritingOptions{Specialization: &spec, Skills: &skills, Certifications: &certs, Industry: &industry}
}

// chosen keeps the AI's choices that are on the company's list, as the list
// spells them, each once, at most max.
func chosen(got *[]string, list *[]string, max int) *[]string {
	if got == nil || list == nil {
		return nil
	}
	byKey := map[string]string{}
	for _, c := range *list {
		byKey[strings.ToLower(c)] = c
	}
	seen := map[string]bool{}
	out := []string{}
	for _, g := range *got {
		c, ok := byKey[strings.ToLower(strings.TrimSpace(g))]
		if !ok || seen[c] || len(out) == max {
			continue
		}
		seen[c] = true
		out = append(out, c)
	}
	if len(out) == 0 {
		return nil
	}
	return &out
}

var countryCode = regexp.MustCompile(`^[A-Z]{2}$`)

func countries(got *[]string) *[]api.CountryCode {
	if got == nil {
		return nil
	}
	seen := map[string]bool{}
	out := []api.CountryCode{}
	for _, g := range *got {
		c := strings.ToUpper(strings.TrimSpace(g))
		if countryCode.MatchString(c) && !seen[c] && len(out) < 50 {
			seen[c] = true
			out = append(out, c)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return &out
}

// WrittenSearch is the search the AI wrote, kept to what the advanced search
// takes: its values, the company's own lists, and the salary cap HyPlug read
// (nil: none, or a role that may not see salaries).
func WrittenSearch(boolean string, f api.TalentWrittenFilters, opts api.SearchWritingOptions, cap *api.SalaryCap) api.CandidateSearch {
	var out api.CandidateSearch
	if b := firstRunes(strings.Join(strings.Fields(boolean), " "), 1000); b != "" {
		out.Boolean = &b
	}
	if f.Availability != nil {
		var av []api.CandidateAvailability
		for _, a := range *f.Availability {
			if v := api.CandidateAvailability(strings.TrimSpace(a)); v.Valid() && !contains(av, v) && len(av) < 4 {
				av = append(av, v)
			}
		}
		if len(av) > 0 {
			out.Availability = &av
		}
	}
	if f.WorkAuthorization != nil {
		var wa []api.WorkAuthorizationKind
		for _, a := range *f.WorkAuthorization {
			if v := api.WorkAuthorizationKind(strings.TrimSpace(a)); v.Valid() && !contains(wa, v) && len(wa) < 5 {
				wa = append(wa, v)
			}
		}
		if len(wa) > 0 {
			out.WorkAuthorization = &wa
		}
	}
	out.Nationality, out.Residence = countries(f.Nationality), countries(f.Residence)
	out.Industry = chosen(f.Industry, opts.Industry, 30)
	out.Specialization = chosen(f.Specialization, opts.Specialization, 30)
	out.Certifications = chosen(f.Certifications, opts.Certifications, 20)
	if out.Skills = chosen(f.Skills, opts.Skills, 20); out.Skills != nil {
		match := api.CandidateSearchSkillsMatchAll
		if m, _ := f.SkillsMatch.Get(); strings.EqualFold(strings.TrimSpace(m), "any") {
			match = api.CandidateSearchSkillsMatchAny
		}
		out.SkillsMatch = &match
	}
	if l, _ := f.Location.Get(); firstRunes(strings.TrimSpace(l), 100) != "" {
		where := firstRunes(strings.TrimSpace(l), 100)
		out.Location = &where
	}
	if d, err := f.NoticeMaxDays.Get(); err == nil && d >= 0 && d <= 365 {
		out.NoticeMaxDays = &d
	}
	if d, err := f.UpdatedWithinDays.Get(); err == nil && d >= 1 && d <= 3650 {
		out.UpdatedWithinDays = &d
	}
	out.ExpectedSalaryMax = cap
	return out
}

// searchesBy says whether a search has anything to search by.
func searchesBy(s api.CandidateSearch) bool {
	return s.Boolean != nil || s.Availability != nil || s.WorkAuthorization != nil || s.Nationality != nil ||
		s.Residence != nil || s.Industry != nil || s.Specialization != nil || s.Certifications != nil || s.Skills != nil ||
		s.Location != nil || s.NoticeMaxDays != nil || s.UpdatedWithinDays != nil || s.ExpectedSalaryMax != nil
}

// firstRunes is the first n characters, nothing added.
func firstRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}

func contains[T comparable](list []T, v T) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}
