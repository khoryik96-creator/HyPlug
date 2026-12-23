package matching

// The words job titles are written with (1.254.8): short forms spelled out
// ("Sr. BA", "HR Exec", "TA Mgr"), one thing written one way in English or
// Malay, and which words name a job. The level and job function guard
// (level.go) and a search's role (role.go) read every title through these,
// so a title counts the same however it is typed.

import (
	"maps"
	"slices"
	"strings"
)

// shortForms are the short forms recruiters and candidates write in titles.
// Those with several common meanings (AM, SM, SA, RM) are left as they are.
var shortForms = map[string]string{
	"sr": "senior", "snr": "senior", "jr": "junior", "jnr": "junior", "exec": "executive", "mgr": "manager", "asst": "assistant",
	"assoc": "associate", "coord": "coordinator", "rep": "representative", "supv": "supervisor", "spv": "supervisor", "supvr": "supervisor",
	"dir": "director", "engr": "engineer", "dept": "department", "hod": "head of department", "mktg": "marketing", "ops": "operations",
	"accts": "accounts", "proj": "project", "mgmt": "management",
	"ba": "business analyst", "pm": "project manager", "pa": "personal assistant", "ea": "executive assistant",
	"ta": "talent acquisition", "hrbp": "hr business partner", "bd": "business development", "bdm": "business development manager",
	"bde": "business development executive", "kam": "key account manager", "dba": "database administrator", "swe": "software engineer",
	"sre": "site reliability engineer",
}

// shortJobs are the short forms that say a whole job by themselves.
var shortJobs = setOf("ba pm pa ea hrbp bdm bde kam dba swe sre")

// spelledOut writes a title's words in full, its job words in the singular.
func spelledOut(words []string) []string {
	out := make([]string, 0, len(words))
	for i, w := range words {
		w = singleJob(w)
		if w == "leads" && i > 0 && i == len(words)-1 { // team leads, never "leads generation"
			w = "lead"
		}
		long, short := shortForms[w]
		if !short || w == "pm" && slices.Contains(words, "sap") { // SAP PM is a module: plant maintenance
			out = append(out, w)
			continue
		}
		out = append(out, strings.Fields(long)...)
	}
	return out
}

// inFull is a role as typed with its short forms spelled out, for reading it
// by meaning ("Sr BA" is a senior business analyst); as typed when it has none.
func inFull(role string) string {
	words := strings.Fields(role)
	for i, w := range words {
		if long, ok := shortForms[singleJob(strings.ToLower(strings.Trim(w, ".,")))]; ok {
			words[i] = long
		}
	}
	return strings.Join(words, " ")
}

// samePhrases and sameWords write one thing one way.
var samePhrases = strings.NewReplacer(
	" chief financial officer ", " chief finance ", " chief technology officer ", " chief it ", " chief information officer ", " chief it ",
	" chief operating officer ", " chief operation ", " chief human resources officer ", " chief hr ", " chief marketing officer ", " chief marketing ",
	" ketua pegawai eksekutif ", " chief executive ", " pengarah urusan ", " managing director ", " fi co ", " fico ",
	" human resources ", " hr ", " human resource ", " hr ", " sumber manusia ", " hr ",
	" information technology ", " it ", " teknologi maklumat ", " it ", " talent acquisition ", " recruitment ", " undang undang ", " legal ",
	" vice president ", " vp ", " quality assurance ", " qa ", " quality control ", " qc ", " pembangunan perniagaan ", " business development ",
)

var sameWords = map[string]string{
	"cfo": "chief finance", "cto": "chief it", "cio": "chief it", "coo": "chief operation", "chro": "chief hr", "cmo": "chief marketing",
	"ceo": "chief executive", "md": "managing director", "gm": "general manager",
	"financial": "finance", "accounting": "accounts", "technology": "it", "ict": "it", "recruiting": "recruitment",
	"purchasing": "procurement", "developer": "engineer", "programmer": "engineer", "lawyer": "counsel", "attorney": "counsel",
	"administrator": "admin", "administration": "admin", "administrative": "admin", "internship": "intern",
	"pengurus": "manager", "kewangan": "finance", "kanan": "senior", "akaun": "accounts", "perakaunan": "accounts", "akauntan": "accountant",
	"jurutera": "engineer", "perisian": "software", "penganalisis": "analyst", "perniagaan": "business", "eksekutif": "executive",
	"pegawai": "officer", "jualan": "sales", "pemasaran": "marketing", "juruaudit": "auditor", "perunding": "consultant", "pengarah": "director",
	"ketua": "head", "penolong": "assistant", "pembantu": "assistant", "timbalan": "deputy", "operasi": "operation", "perolehan": "procurement",
	"sistem": "system", "projek": "project", "mekanikal": "mechanical", "elektrik": "electrical", "awam": "civil",
	"penyelia": "supervisor", "pengeluaran": "production", "gudang": "warehouse", "logistik": "logistics", "kualiti": "quality",
	"keselamatan": "safety", "tapak": "site", "dalaman": "internal", "kerani": "clerk", "setiausaha": "secretary", "pentadbiran": "admin", "juruteknik": "technician",
	"jururawat": "nurse", "peguam": "counsel", "pelatih": "trainee",
}

// The kinds of job word any job may have beside what it is about: a "Sales
// Executive" and a "Sales Representative" do one job, a "Sales Manager" or a
// "Sales Supervisor" another.
const (
	kindTrainee    = 1 << iota // intern, trainee
	kindStaff                  // executive, officer, specialist; an analyst or an engineer too
	kindSupervisor             // supervisor, team leader
	kindManager
	kindHead // head, director, VP, C-level
	kindAny  = kindTrainee | kindStaff | kindSupervisor | kindManager | kindHead
)

var (
	// littleWords say nothing of the job; rankWords only how senior.
	littleWords = setOf("of the and or for a an in at to cum")
	rankWords   = setOf("senior junior principal lead staff intern trainee graduate deputy")
	// The job words of any job, by kind; aroundJobs say how wide it is.
	traineeWords    = setOf("intern trainee apprentice student")
	staffWords      = setOf("executive officer assistant specialist coordinator associate representative")
	supervisorWords = setOf("supervisor leader")
	managerWords    = setOf("manager controller")
	headWords       = setOf("head director chief president vp founder")
	aroundJobs      = setOf("general managing group regional country department")
	anyJob          = together(staffWords, supervisorWords, managerWords, headWords, aroundJobs)
	// jobNouns end a job title that says what the job is by itself.
	jobNouns = setOf(`analyst engineer accountant auditor consultant architect scientist designer recruiter counsel nurse technician tester
		planner buyer secretary clerk owner master partner strategist adviser advisor broker underwriter actuary economist surveyor
		draughtsman draftsman pharmacist doctor teacher lecturer tutor trainer chef cook driver writer editor copywriter paralegal
		receptionist bookkeeper cashier mechanic electrician operator researcher chemist biologist headhunter solicitor
		merchandiser storekeeper dispatcher paramedic dietitian physiotherapist radiographer statistician`)
	// ofWhat are the job nouns that need to say of what: "SAP FICO consultant
	// or analyst" is an SAP FICO analyst, "nurse or doctor" any doctor.
	ofWhat = setOf("analyst engineer consultant architect scientist designer technician tester planner owner master partner strategist adviser advisor operator researcher")
	// leaders are the titles written as "Head of Finance".
	leaders = setOf("head director vp chief")
	// topJobs are titles said in letters.
	topJobs = setOf("ceo cfo cto cio coo chro cmo md gm")
	// written are words recruiters write in capitals.
	written = setOf("ceo cfo cto cio coo chro cmo md gm vp avp hr it sap fico erp sql qa bi ui ux pa abap mm sd aws seo ba pm ea ta hrbp bd bdm bde kam dba sre")
	// backOffice are the words of those who support a selling team. Selling is
	// another job; in HR, finance or projects theirs is the job itself ("HR &
	// Admin Executive", "Project Coordinator").
	backOffice = setOf("admin coordinator support clerk secretary")
)

func together(sets ...map[string]bool) map[string]bool {
	out := map[string]bool{}
	for _, s := range sets {
		maps.Copy(out, s)
	}
	return out
}

func hasAny(words, of map[string]bool) bool {
	for w := range words {
		if of[w] {
			return true
		}
	}
	return false
}

func hasAll(words map[string]bool, wanted []string) bool {
	return !slices.ContainsFunc(wanted, func(w string) bool { return !words[w] })
}

// kindOf is the kind of job a title's words say, by the highest of them
// ("Assistant Sales Manager" is a manager). One at the level between, a
// financial controller or an associate director, is both a manager and a head.
func kindOf(words map[string]bool, level int) int {
	switch {
	case hasAny(words, traineeWords):
		return kindTrainee
	case level == LevelSeniorManager:
		return kindManager | kindHead
	case hasAny(words, headWords), words["general"] && words["manager"]:
		return kindHead
	case hasAny(words, managerWords):
		return kindManager
	case hasAny(words, supervisorWords), words["lead"] && !hasAny(words, jobNouns): // a lead analyst is an analyst
		return kindSupervisor
	}
	return kindStaff
}

// sells says whether a title's words are a selling job's.
func sells(words map[string]bool) bool {
	return words["sales"] || words["telesales"] || words["business"] && words["development"] ||
		(words["account"] || words["relationship"]) && !words["accounts"]
}

// supportsSelling says whether they are the back office of one: a sales
// admin, coordinator or assistant, not an assistant sales manager.
func supportsSelling(words map[string]bool, kind int) bool {
	return sells(words) && (hasAny(words, backOffice) || words["assistant"] && kind&kindStaff != 0)
}

// single is a word without its plural ("analysts" is "analyst"; "sales" and "accounts" stay).
func single(w string) string {
	if len(w) > 3 && strings.HasSuffix(w, "s") && !keepS.MatchString(w) {
		return w[:len(w)-1]
	}
	return w
}

// singleJob is a job word without its plural ("BAs", "secretaries"); any other word as it is.
func singleJob(w string) string {
	low := strings.ToLower(w)
	for _, end := range []string{"ies", "s"} {
		one, many := strings.CutSuffix(low, end)
		if end == "ies" {
			one += "y"
		}
		if many && namesJob(one) {
			if end == "ies" {
				return w[:len(w)-3] + "y"
			}
			return w[:len(w)-1]
		}
	}
	return w
}

// namesJob says whether a word, in the singular, is a job word, or a job said in letters.
func namesJob(w string) bool { return endsJob(w) || topJobs[w] || shortJobs[w] }

// endsJob says whether a word ends a job title that says before it what the
// job is about: business analyst, HR admin, marketing intern.
func endsJob(w string) bool {
	whole := inOneWord(w)
	return jobNouns[whole] || anyJob[whole] && !aroundJobs[whole] || traineeWords[whole] || w == "admin" || w == "administrator"
}

// inOneWord is a word as titleWords writes it (developer is engineer).
func inOneWord(w string) string {
	if long, ok := shortForms[w]; ok {
		w = long
	}
	if same, ok := sameWords[w]; ok {
		return same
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
