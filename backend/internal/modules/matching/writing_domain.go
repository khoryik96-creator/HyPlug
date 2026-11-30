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
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/boolsearch"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// The most choices of each list sent to the AI, and the longest a choice may be.
const (
	writingOptionsMax = 500
	writingSaidMax    = 2000
)

// capSaid is a salary cap said: a word that caps it, then an amount or a
// range ("under RM 8k", "budget 9,500", "max SGD 6000", "8-9k", "up to 120k a
// year", "max 6000 SGD"). Groups: 1 the word, 2 a currency before, 3 the
// amount (or a range's start), 4 its k, 5 a range's end, 6 its k, 7 a
// currency after, 8 per year, 9 per month.
var capSaid = regexp.MustCompile(`(?i)\b(under|below|less\s+than|lower\s+than|max(?:imum)?|up\s*to|not\s+more\s+than|no\s+more\s+than|within|budget(?:\s+(?:of|is|around|about|roughly))*|cap(?:ped)?\s+at)\s*:?\s*` +
	`(RM|MYR|SGD|S\$|USD|US\$|\$)?\s*(\d(?:[\d,]*\d)?(?:\.\d+)?)\s*(k|thousand)?` +
	`(?:\s*(?:-|–|to)\s*(?:RM|MYR|SGD|S\$|USD|US\$|\$)?\s*(\d(?:[\d,]*\d)?(?:\.\d+)?)\s*(k|thousand)?)?\b` +
	`(?:\s*(RM|MYR|ringgit|SGD|S\$|sing(?:apore)?\s+dollars?|USD|US\$|US\s+dollars?))?` +
	`(?:(\s*(?:a|per|/)\s*(?:year|yr|annum)|\s*p\.?\s?a\.?|\s+annual(?:ly)?)|(\s*(?:a|per|/)\s*(?:month|mth|mo)\b))?`)

// moneySaid says a request is about money (a cap said bare, "under 8000", is a
// salary then; "max 1500 headcount" is not).
var moneySaid = regexp.MustCompile(`(?i)\b(?:salary|salaries|pay|package|gaji|remuneration|ctc|ringgit|budget|expect(?:s|ed|ing)?)\b`)

// saidCap is a salary cap said, where it was said.
type saidCap struct {
	from, to int
	cap      api.SalaryCap
}

// capsSaid is every salary cap said, per month (a yearly one divided by 12):
// an amount after a word that caps it, with a currency, a k, a per month or
// year, a budget, or money talked about; of 1,000 or more ("within 2 weeks",
// "max 5 years" are not salaries). A range's end is the cap.
func capsSaid(said string) []saidCap {
	money := moneySaid.MatchString(said)
	var out []saidCap
	for _, m := range capSaid.FindAllStringSubmatchIndex(said, -1) {
		part := func(i int) string {
			if m[2*i] < 0 {
				return ""
			}
			return said[m[2*i]:m[2*i+1]]
		}
		word := strings.ToLower(part(1))
		start, end := amountOf(part(3)), amountOf(part(5))
		if part(4) != "" {
			start *= 1000
		}
		if part(6) != "" {
			end *= 1000
			if part(4) == "" && start < 1000 {
				start *= 1000 // "8-9k": both thousands
			}
		}
		n := start
		if part(5) != "" {
			n = end
		}
		saysMoney := money || part(2) != "" || part(7) != "" || part(4) != "" || part(6) != "" || part(8) != "" || part(9) != "" ||
			strings.HasPrefix(word, "budget") || strings.HasPrefix(word, "cap")
		if !saysMoney {
			continue // a count, not money: "max 1500 headcount"
		}
		if part(8) != "" {
			n /= 12
		}
		if n < 1000 || n > 1e9 {
			continue
		}
		out = append(out, saidCap{from: m[0], to: m[1], cap: api.SalaryCap{Amount: strconv.FormatInt(int64(math.Round(n)), 10), Currency: currencyOf(part(2), part(7))}})
	}
	return out
}

func amountOf(s string) float64 {
	n, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", ""), 64)
	if err != nil {
		return 0
	}
	return n
}

// currencyOf is the currency said before or after an amount (ringgit when none).
func currencyOf(before, after string) string {
	c := strings.ToUpper(strings.Join(strings.Fields(before+after), " "))
	switch {
	case strings.HasPrefix(c, "SGD"), strings.HasPrefix(c, "S$"), strings.HasPrefix(c, "SING"):
		return "SGD"
	case strings.HasPrefix(c, "USD"), strings.HasPrefix(c, "US"), c == "$":
		return "USD"
	}
	return "MYR"
}

// SalaryCapFrom is the expected salary cap said, per month, or nil when none
// was said (the first, when several were).
func SalaryCapFrom(said string) *api.SalaryCap {
	if caps := capsSaid(said); len(caps) > 0 {
		return &caps[0].cap
	}
	return nil
}

// ForTheAI is what was said as the AI is given it: every salary cap said
// taken out whole ("budget is around 9,500 a month"), then every other
// amount that may be money (redact.WithoutAmounts); counts and years stay.
func ForTheAI(said string) string {
	caps := capsSaid(said)
	for i := len(caps) - 1; i >= 0; i-- {
		said = said[:caps[i].from] + redact.AmountRemoved + said[caps[i].to:]
	}
	return redact.WithoutAmounts(said)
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
		if _, err := boolsearch.Parse(b); err == nil { // one that cannot be read is left out: searching would fail
			out.Boolean = &b
		}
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
