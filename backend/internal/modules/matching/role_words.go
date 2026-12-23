package matching

// Reading a role as recruiters write it (1.254.7): "Business Analysts",
// "Head of Finance", "Pengurus Kewangan", "CFO", "accountants or finance
// managers", and the job title a boolean search plainly has in it. Whether a
// title is the role is decided on its words, whatever their order, in English
// or the common Malay forms (title_forms.go); how near another title comes is
// the meaning module's to say.

import (
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

var (
	// cutPlurals are the plurals a job title keeps, as a search without the AI
	// cuts them: account* executive* is an accounts executive, whom an account
	// executive (sales) is not.
	cutPlurals = map[string]string{"account*": "accounts", "sale*": "sales", "operation*": "operations", "resource*": "resources"}
	// notARole are the words an answer without a role starts with ("any
	// candidate"); a job title may start with them too ("staff nurse").
	notARole = setOf("none any anyone anybody somebody someone person people candidate candidates staff talent talents those profiles n na")

	roleEnds   = regexp.MustCompile(`(?i)\s+(?:for|with|who|whose|that|in|at|from|based|having|knowing)\s.*$|\s+[-–—/|]\s.*$|[(|;:].*$`)
	roleStarts = regexp.MustCompile(`(?i)^(?:(?:an?|the|any|some|good|strong|experienced)\s+)+`)
	keepS      = regexp.MustCompile(`(?:ss|us|is|ics|sales|accounts)$`)
	betweens   = regexp.MustCompile(`(?i)\s*[,/&]\s*(?:or\s+|and\s+)?|\s+(?:or|and)\s+`)
)

// orJob joins the jobs a search is for: "accountant or finance manager".
const orJob = " or "

const (
	mostJobs = 3   // jobs one search is ranked for
	longest  = 100 // characters of a role (the contract's)
)

// joined are the jobs asked for as one role, as many as it has room for.
func joined(jobs []string) string {
	role := jobs[0]
	for _, j := range jobs[1:] {
		if utf8.RuneCountInString(role+orJob+j) > longest {
			break
		}
		role += orJob + j
	}
	return role
}

// CleanRole is a role as asked for, made a job title: without what follows it
// ("business analysts with SQL"), in the singular; each of them when several
// jobs are named ("accountants and finance managers"); "" when it is none
// ("people who know Snowflake", "none").
func CleanRole(text string) string {
	jobs := jobsIn(text)
	if len(jobs) > 1 {
		return joined(jobs)
	}
	return cleanJob(jobs[0])
}

func cleanJob(text string) string {
	t := strings.Trim(strings.Join(strings.Fields(strings.ReplaceAll(text, "*", "")), " "), `"'“”‘’.,-– `)
	t = strings.TrimSpace(roleStarts.ReplaceAllString(roleEnds.ReplaceAllString(t, ""), ""))
	if left, _, found := strings.Cut(t, ","); found && len(strings.Fields(left)) > 1 { // never "Head, Finance"
		t = left
	}
	words := strings.Fields(t)
	if len(words) == 0 || noJob(t) {
		return ""
	}
	words[len(words)-1] = singleJob(words[len(words)-1])
	return strings.Join(words, " ")
}

// noJob says whether a text is an answer without a role: it starts as one
// does and is no job title ("any candidate", never "talent acquisition").
func noJob(text string) bool {
	first := titleWords(strings.NewReplacer("/", "", ".", "").Replace(text))
	return (len(first) == 0 || notARole[first[0]]) && !isTitle(bare(text))
}

// jobsIn are the jobs a role names: two in "accountants and finance
// managers" and in "data engineers or scientists", one in "sales and
// marketing manager".
func jobsIn(text string) []string {
	pieces := betweens.Split(strings.TrimSpace(text), -1)
	if len(pieces) == 1 {
		return []string{text}
	}
	either := strings.Contains(strings.ToLower(text), orJob)
	var jobs []string
	for _, p := range pieces {
		job := cleanJob(p)
		words := strings.Fields(job)
		if len(words) == 0 {
			return []string{text}
		}
		if w := inOneWord(strings.ToLower(words[0])); len(jobs) > 0 && len(words) == 1 && (ofWhat[w] || anyJob[w]) { // SAP FICO consultant or analyst
			words = append(subjectOf(jobs[len(jobs)-1]), words...)
		} else if either && !isTitle(bare(job)) { // sales or marketing executive
			end := strings.Fields(cleanJob(pieces[len(pieces)-1]))
			words = append(words, end[max(0, len(end)-1):]...)
		}
		job = strings.Join(words, " ")
		if !isTitle(bare(job)) {
			return []string{text}
		}
		if !slices.ContainsFunc(jobs, func(j string) bool { return sameJob(j, job) }) && len(jobs) < mostJobs {
			jobs = append(jobs, job)
		}
	}
	return jobs
}

// subjectOf is what a job is about: SAP FICO of an SAP FICO consultant, finance of a head of finance.
func subjectOf(job string) []string {
	words := strings.Fields(job)
	if i := slices.Index(words, "of"); i >= 0 {
		return slices.Clone(words[i+1:])
	}
	return slices.Clone(words[:len(words)-1])
}

// sameJob says whether two titles are the same words ("BA", "business analyst").
func sameJob(a, b string) bool { return slices.Equal(titleWords(a), titleWords(b)) }

// bare is an alternative of a boolean as words: "analysts*" is analyst
// ("human resources" stays).
func bare(alt string) []string {
	words := strings.Fields(strings.ToLower(alt))
	for i, w := range words {
		if whole, ok := cutPlurals[w]; ok {
			words[i] = whole
		} else {
			words[i] = strings.ReplaceAll(w, "*", "")
		}
	}
	if n := len(words); n > 0 {
		words[n-1] = singleJob(words[n-1])
	}
	return words
}

// isTitle says whether words are plainly a job title by themselves.
func isTitle(words []string) bool {
	n := len(words)
	if n == 0 {
		return false
	}
	last := words[n-1]
	switch {
	case n == 1:
		return jobNouns[inOneWord(last)] || inOneWord(last) == "supervisor" || topJobs[last] || shortJobs[last]
	case namesJob(last):
		return true
	}
	return leaders[words[0]] || strings.HasPrefix(strings.Join(words, " "), "vice president")
}

// inWords writes a role worked out from a boolean as recruiters write it: "SAP FICO consultant".
func inWords(words []string) string {
	out := make([]string, len(words))
	for i, w := range words {
		if written[w] {
			w = strings.ToUpper(w)
		}
		out[i] = w
	}
	return strings.Join(out, " ")
}

const mostBefore = 3 // words before a job word taken as part of the title

// RoleFor is the role a search is ranked for ("" for none): the one given,
// tidied, or when that is no job title, or none was given, the one its
// boolean's own words plainly name. A title three or more levels from it
// that the boolean asks for beside it is a job asked for too ("accountant"
// OR "finance manager"): measured against the first alone, its holders would
// all be put apart.
func RoleFor(given string, parts [][]string) string {
	role := CleanRole(given)
	asked := role != ""
	if !asked {
		if role = roleIn(parts); role == "" {
			return ""
		}
	}
	titles, beside := titlesBeside(role, parts)
	if !beside {
		return role
	}
	jobs := jobsIn(role)
	for _, t := range titles {
		read := readTitle(t, "")
		far := !slices.ContainsFunc(jobs, func(j string) bool {
			job := readTitle(j, "")
			if asked { // another job function is another name for the role given (NewRole)
				job.families = nil
			}
			return !job.farFrom(read)
		})
		if far && len(jobs) < mostJobs {
			jobs = append(jobs, inWords(strings.Fields(t)))
		}
	}
	return joined(jobs)
}

// roleIn is the first job title a boolean's own words plainly name, "" for
// none (snowflake AND dbt): parts is what must appear, each with its
// alternatives (boolsearch's Parts).
func roleIn(parts [][]string) string {
	var before []string // the words right before, side by side
	rank := ""
	for _, alts := range parts {
		if len(alts) == 1 && (alts[0] == "senior" || alts[0] == "junior" || alts[0] == "principal") {
			rank = alts[0]
		}
	}
	senior := func(words []string) string {
		if rank != "" && !slices.Contains(words, rank) {
			words = append([]string{rank}, words...)
		}
		return inWords(words)
	}
	for i, alts := range parts {
		first := bare(alts[0])
		if len(first) == 1 {
			job := inOneWord(first[0])
			if leaders[job] && i+1 < len(parts) { // head finance: Head of Finance
				if next := bare(parts[i+1][0]); len(next) > 0 && !isTitle(next) && !anyJob[inOneWord(next[0])] {
					return inWords(append([]string{first[0], "of"}, next...))
				}
			}
			if endsJob(first[0]) && len(before) > 0 {
				return senior(append(slices.Clone(before), first...))
			}
		}
		for _, alt := range alts {
			if words := bare(alt); isTitle(words) {
				return senior(words)
			}
		}
		if len(alts) == 1 {
			before = append(before, first...)
			before = before[max(0, len(before)-mostBefore):]
		} else {
			before = nil
		}
	}
	return ""
}

// OtherNames are the other names a role has in its boolean: its alternatives
// that are titles too ("finance director" beside "head of finance"), and the
// role with the boolean's other job words ("SAP FICO analyst" for a
// consultant). A title that must appear as well ("finance manager" AND
// accountant) is something they must have, not a name for the role.
func OtherNames(role string, parts [][]string) []string {
	titles, _ := titlesBeside(role, parts)
	return titles
}

// titlesBeside are those names, and whether the boolean has the role itself
// beside them; when it does not (the role in other words), they are the
// titles it looks for first.
func titlesBeside(role string, parts [][]string) (titles []string, beside bool) {
	jobs := jobsIn(role)
	mine := bare(jobs[0])
	var first []string
	for i, alts := range parts {
		swaps := false // the role's own job word is one of them
		for _, alt := range alts {
			if w := bare(alt); len(w) == 1 && len(mine) > 1 && inOneWord(w[0]) == inOneWord(mine[len(mine)-1]) {
				swaps = true
			}
		}
		whole := swaps && saysAny(slices.Delete(slices.Clone(parts), i, i+1), mine[:len(mine)-1])
		if swaps && !whole { // any manager, for a project manager: wider than the role
			continue
		}
		var found []string
		for _, alt := range alts {
			w := bare(alt)
			if whole && len(w) == 1 {
				w = append(slices.Clone(mine[:len(mine)-1]), w[0])
			}
			t := strings.Join(w, " ")
			same := func(o string) bool { return sameJob(o, t) }
			if isTitle(w) && !slices.ContainsFunc(jobs, same) && !slices.ContainsFunc(titles, same) && !slices.ContainsFunc(found, same) {
				found = append(found, t)
			}
		}
		if whole || slices.ContainsFunc(alts, func(alt string) bool { return namesOne(alt, jobs) }) {
			titles, beside = append(titles, found...), true
		} else if first == nil {
			first = found
		}
	}
	if !beside {
		return first, false
	}
	return titles, true
}

// saysAny says whether a boolean's parts have one of these words.
func saysAny(parts [][]string, words []string) bool {
	wanted := wordSet(titleWords(strings.Join(words, " ")))
	for _, alts := range parts {
		for _, alt := range alts {
			if hasAny(wordSet(titleWords(strings.Join(bare(alt), " "))), wanted) {
				return true
			}
		}
	}
	return false
}

// namesOne says whether an alternative is one of the jobs, however senior: "senior accountant" for an accountant.
func namesOne(alt string, jobs []string) bool {
	words := wordSet(titleWords(strings.Join(bare(alt), " ")))
	return slices.ContainsFunc(jobs, func(job string) bool {
		says := slices.DeleteFunc(titleWords(job), func(w string) bool { return littleWords[w] || rankWords[w] })
		return len(says) > 0 && hasAll(words, says)
	})
}
