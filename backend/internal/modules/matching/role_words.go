package matching

// Reading a role as recruiters write it (1.254.3): "Business Analysts",
// "Head of Finance", "Pengurus Kewangan", "CFO", and the job title a boolean
// search plainly has in it. Whether a title is the role is decided on its
// words, whatever their order, in English or the common Malay forms; how
// near another title comes is the meaning module's to say.

import (
	"regexp"
	"slices"
	"strings"
)

// samePhrases and sameWords write one thing one way.
var samePhrases = strings.NewReplacer(
	" chief financial officer ", " chief finance ", " chief technology officer ", " chief it ", " chief information officer ", " chief it ",
	" chief operating officer ", " chief operation ", " chief human resources officer ", " chief hr ", " chief marketing officer ", " chief marketing ",
	" ketua pegawai eksekutif ", " chief executive ", " pengarah urusan ", " managing director ", " fi co ", " fico ",
	" human resources ", " hr ", " human resource ", " hr ", " sumber manusia ", " hr ",
	" information technology ", " it ", " teknologi maklumat ", " it ", " talent acquisition ", " recruitment ", " undang undang ", " legal ",
	" vice president ", " vp ",
)

var sameWords = map[string]string{
	"cfo": "chief finance", "cto": "chief it", "cio": "chief it", "coo": "chief operation", "chro": "chief hr", "cmo": "chief marketing",
	"ceo": "chief executive", "md": "managing director", "gm": "general manager",
	"sr": "senior", "snr": "senior", "jr": "junior", "mgr": "manager", "asst": "assistant", "exec": "executive", "dept": "department",
	"financial": "finance", "accounting": "accounts", "technology": "it", "ict": "it", "recruiting": "recruitment",
	"purchasing": "procurement", "developer": "engineer", "programmer": "engineer", "lawyer": "counsel",
	"pengurus": "manager", "kewangan": "finance", "kanan": "senior", "akaun": "accounts", "akauntan": "accountant", "jurutera": "engineer",
	"perisian": "software", "penganalisis": "analyst", "perniagaan": "business", "eksekutif": "executive", "pegawai": "officer",
	"jualan": "sales", "pemasaran": "marketing", "juruaudit": "auditor", "perunding": "consultant", "pengarah": "director",
	"ketua": "head", "penolong": "assistant", "timbalan": "deputy", "operasi": "operation", "perolehan": "procurement",
	"sistem": "system", "projek": "project", "mekanikal": "mechanical", "elektrik": "electrical", "awam": "civil",
}

var (
	// littleWords say nothing of the job; rankWords only how senior.
	littleWords = setOf("of the and for a an in at to cum")
	rankWords   = setOf("senior junior principal lead intern trainee graduate deputy")
	// anyJob are the job words a title has beside what it is about: a "Sales
	// Executive" and a "Sales Representative" do one job, a "Sales Engineer" another.
	anyJob = setOf(`executive officer assistant specialist coordinator associate administrator representative manager head director
		supervisor controller chief president vp leader general managing group regional country department founder`)
	// jobNouns end a job title that says what the job is by itself.
	jobNouns = setOf(`analyst engineer accountant auditor consultant architect scientist designer recruiter counsel nurse technician tester
		planner buyer secretary clerk owner master partner strategist adviser advisor broker underwriter actuary economist surveyor
		draughtsman draftsman pharmacist doctor teacher lecturer tutor trainer chef cook driver writer editor copywriter paralegal
		receptionist bookkeeper cashier mechanic electrician operator supervisor researcher chemist biologist headhunter solicitor
		merchandiser storekeeper dispatcher paramedic dietitian physiotherapist radiographer statistician`)
	// leaders are the titles written as "Head of Finance".
	leaders = setOf("head director vp chief")
	// topJobs are titles said in letters.
	topJobs = setOf("ceo cfo cto cio coo chro cmo md gm")
	// written are words recruiters write in capitals.
	written = setOf("ceo cfo cto cio coo chro cmo md gm vp avp hr it sap fico erp sql qa bi ui ux pa abap mm sd aws seo")
	// cutPlurals are the plurals a job title keeps, as a search without the AI
	// cuts them: account* executive* is an accounts executive, whom an account
	// executive (sales) is not.
	cutPlurals = map[string]string{"account*": "accounts", "sale*": "sales", "operation*": "operations", "resource*": "resources"}
	// notARole are words an answer without a role starts with.
	notARole = setOf("none any anyone anybody somebody someone person people candidate candidates staff talent talents those profiles n na")

	roleEnds = regexp.MustCompile(`(?i)\s+(?:for|with|who|whose|that|in|at|from|based|having|knowing)\s.*$|\s+[-–—/|]\s.*$|[(|;:].*$`)
	keepS    = regexp.MustCompile(`(?:ss|us|is|ics|sales|accounts)$`)
)

// single is a word without its plural ("analysts" is "analyst"; "sales" and "accounts" stay).
func single(w string) string {
	if len(w) > 3 && strings.HasSuffix(w, "s") && !keepS.MatchString(w) {
		return w[:len(w)-1]
	}
	return w
}

// titleWords are a title's words, each thing written one way.
func titleWords(title string) []string {
	t := normalTitle(title)
	for range 2 { // phrases that share a space
		t = samePhrases.Replace(t)
	}
	var out []string
	for _, w := range strings.Fields(t) {
		w = single(w)
		if same, ok := sameWords[w]; ok {
			w = same
		}
		out = append(out, strings.Fields(w)...)
	}
	return out
}

// CleanRole is a role as asked for, made a job title: without what follows it
// ("business analysts with SQL"), in the singular; "" when it is none
// ("people who know Snowflake", "none").
func CleanRole(text string) string {
	t := strings.Trim(strings.Join(strings.Fields(strings.ReplaceAll(text, "*", "")), " "), `"'“”‘’.,-– `)
	t = strings.TrimSpace(roleEnds.ReplaceAllString(t, ""))
	if left, _, found := strings.Cut(t, ","); found && len(strings.Fields(left)) > 1 { // never "Head, Finance"
		t = left
	}
	words := strings.Fields(t)
	if len(words) == 0 || notARole[strings.NewReplacer("/", "", ".", "").Replace(strings.ToLower(words[0]))] {
		return ""
	}
	words[len(words)-1] = singleJob(words[len(words)-1])
	return strings.Join(words, " ")
}

// inOneWord is a word as titleWords writes it (developer is engineer).
func inOneWord(w string) string {
	if same, ok := sameWords[w]; ok {
		return same
	}
	return w
}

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

// singleJob is a job word without its plural; any other word as it is.
func singleJob(w string) string {
	many := strings.ToLower(w)
	if one := single(many); jobNouns[inOneWord(one)] || anyJob[one] || topJobs[one] {
		return w[:len(w)-(len(many)-len(one))]
	}
	return w
}

// isTitle says whether words are plainly a job title by themselves.
func isTitle(words []string) bool {
	n := len(words)
	if n == 0 {
		return false
	}
	last := inOneWord(words[n-1])
	switch {
	case n == 1:
		return jobNouns[last] || topJobs[words[0]]
	case jobNouns[last] || anyJob[last] || topJobs[words[n-1]]:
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

// RoleIn is the role a boolean's own words plainly name, "" for none
// (snowflake AND dbt): parts is what must appear, each with its alternatives
// (boolsearch's Parts).
func RoleIn(parts [][]string) string {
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
			if (jobNouns[job] || anyJob[job]) && len(before) > 0 {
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

// OtherNames are the boolean's other names for a role: its alternatives that
// are titles too ("finance director" beside "head of finance"), and the role
// with the boolean's other job words ("SAP FICO analyst" for a consultant).
func OtherNames(role string, parts [][]string) []string {
	var out []string
	add := func(words []string) {
		if t := strings.Join(words, " "); t != "" && !strings.EqualFold(t, role) && !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	mine := bare(role)
	for _, alts := range parts {
		swaps := false // the role's own job word is one of them
		for _, alt := range alts {
			if w := bare(alt); len(w) == 1 && len(mine) > 1 && inOneWord(w[0]) == inOneWord(mine[len(mine)-1]) {
				swaps = true
			}
		}
		for _, alt := range alts {
			w := bare(alt)
			switch {
			case len(w) == 1 && swaps:
				add(append(slices.Clone(mine[:len(mine)-1]), w[0]))
			case isTitle(w):
				add(w)
			}
		}
	}
	return out
}
