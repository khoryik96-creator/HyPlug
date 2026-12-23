package matching

// The level and job function guard (1.252.0), with no AI: a candidate's
// seniority, read from their current title, and the job's, read from its
// title, in English and the common Malay forms; and the job function family
// each title names. Someone two or more levels from the job, or from a
// clearly different job function, is pushed down the possible candidates:
// a managing director whose CV mentions SAP, finance and ERP is not a
// candidate for a "SAP FICO Business Analyst" role, however many of its
// words their CV has.

import (
	"regexp"
	"sort"
	"strings"
)

// Levels, low to high.
const (
	LevelIntern        = 0 // intern, trainee
	LevelExecutive     = 1 // executive, associate, analyst, officer, junior, assistant, staff (nurse)
	LevelSenior        = 2 // senior
	LevelLead          = 3 // lead, supervisor, principal, assistant manager
	LevelManager       = 4 // manager, controller (a financial controller is a senior manager)
	LevelSeniorManager = 5 // senior manager, associate director
	LevelDirector      = 6 // head, director, general manager
	LevelTop           = 7 // vice president, C-level, managing director, CEO
)

// levelWords are the words that say how senior, by level. The longest are
// read first, each once ("assistant manager" is 3, not 1 and 4), and a title
// takes the highest it names. Short forms (exec, asst, mgr) are spelled out
// before (title_forms.go).
var levelWords = map[int]string{
	LevelIntern: "intern|internship|trainee|graduate trainee|management trainee|apprentice|industrial training|student|" +
		"pelatih|pelajar|latihan industri|praktikal",
	LevelExecutive: "executive|associate|analyst|officer|junior|assistant|clerk|admin|administrator|coordinator|" +
		"specialist|consultant|engineer|developer|programmer|accountant|auditor|representative|technician|scientist|designer|tester|staff|" +
		"executive assistant|personal assistant|account executive|sales executive|" +
		"eksekutif|pegawai|penolong|pembantu|kerani|jurutera|akauntan|juruaudit|penganalisis|perunding|juruteknik",
	LevelSenior: "senior|kanan|senior executive|senior analyst|senior engineer|senior consultant|senior accountant|eksekutif kanan|pegawai kanan|" +
		"counsel|lawyer",
	LevelLead: "lead|team lead|tech lead|principal|supervisor|team leader|section head|assistant manager|deputy manager|" +
		"assistant vice president|avp|chief accountant|chief engineer|penyelia|penolong pengurus|timbalan pengurus|ketua unit",
	LevelManager:       "manager|controller|pengurus|ketua bahagian",
	LevelSeniorManager: "senior manager|associate director|senior controller|financial controller|finance controller|group controller|regional manager|pengurus kanan",
	LevelDirector: "head|head of|director|general manager|gm|country manager|senior director|pengarah|ketua jabatan|pengurus besar|" +
		"timbalan pengarah|general counsel",
	LevelTop: "vice president|vp|svp|evp|senior vice president|executive vice president|chief|managing director|md|" +
		"executive director|ceo|cfo|coo|cto|cio|chro|cmo|president|founder|co founder|group managing director|" +
		"chief executive officer|chief financial officer|chief operating officer|chief technology officer|" +
		"pengarah urusan|ketua pegawai eksekutif|presiden|naib presiden|pengasas",
}

// LevelNames name the levels in what recruiters see.
var levelNames = map[int]string{
	LevelIntern: "intern", LevelExecutive: "executive", LevelSenior: "senior", LevelLead: "lead",
	LevelManager: "manager", LevelSeniorManager: "senior manager", LevelDirector: "director", LevelTop: "C-level",
}

// Job function families, by the words a title has. A title may name more
// than one ("SAP FICO Business Analyst": IT and finance; "General Manager,
// Finance": general management and finance).
const (
	famGeneral   = "general management"
	famFinance   = "finance"
	famIT        = "IT"
	famHR        = "HR"
	famSales     = "sales and marketing"
	famEngineer  = "engineering"
	famOps       = "operations"
	famLegal     = "legal"
	famAdmin     = "administration"
	famHealth    = "healthcare"
	famEducation = "education"
	famNone      = "" // says none
)

var familyWords = map[string]string{
	famGeneral: "managing director|md|ceo|chief executive|chief executive officer|general manager|gm|country manager|president|" +
		"founder|co founder|chief operating officer|coo|executive director|business owner|group managing director|" +
		"pengarah urusan|ketua pegawai eksekutif|pengurus besar|presiden|pengasas",
	famFinance: "finance|financial|accountant|accounting|accounts|audit|auditor|tax|taxation|treasury|controller|cfo|fico|fi co|" +
		"credit control|bookkeeper|costing|kewangan|akaun|perakaunan|akauntan|juruaudit|cukai",
	famIT: "software|developer|programmer|it|ict|system|systems|sap|erp|abap|data|database|network|cloud|devops|cyber|" +
		"cybersecurity|web|frontend|backend|full stack|fullstack|technology|business analyst|business analysis|cto|cio|teknologi maklumat",
	famHR: "hr|human resource|human resources|talent|recruitment|recruiter|people|payroll|learning and development|chro|" +
		"sumber manusia|perekrutan",
	famSales: "sales|marketing|business development|account manager|account executive|key account|brand|digital marketing|" +
		"cmo|jualan|pemasaran|pembangunan perniagaan",
	// Engineer, engineering or jurutera alone names no function: software
	// engineering is IT, an "Engineering Manager" may lead either.
	famEngineer: "mechanical|electrical|civil|chemical|process engineer|production|manufacturing|maintenance|" +
		"structural|mekanikal|elektrik|awam|kimia",
	famOps:       "operations|supply chain|procurement|purchasing|logistics|warehouse|buyer|planner|operasi|perolehan|pembelian|logistik|gudang",
	famLegal:     "legal|lawyer|counsel|advocate|solicitor|undang undang|peguam",
	famAdmin:     "admin|administrative|administration|secretary|receptionist|clerk|pentadbiran|setiausaha|kerani",
	famHealth:    "nurse|doctor|pharmacist|medical|clinic|clinical|jururawat|doktor|farmasi",
	famEducation: "teacher|lecturer|tutor|guru|pensyarah",
	// A vice president is no president: the rest of the title says of what.
	famNone: "vice president|naib presiden",
}

type phrase struct {
	words string
	value string
	level int
}

var (
	levelPhrases  = phrasesOf(levelWords, nil)
	familyPhrases = phrasesOf(nil, familyWords)
	nonWord       = regexp.MustCompile(`[^\p{L}\p{N}]+`)
	// "Personal Assistant to the CEO": whom they work for says nothing of their level or function.
	forWhom = regexp.MustCompile(`(?i)\s(?:reporting\s|reports\s)?to\s(?:the\s)?(?:group\s|regional\s|deputy\s)?(?:ceo|cfo|coo|md|managing director|chief|director|president|founder|head|general manager|gm)\b.*$`)
	// "Business Analyst, CEO's Office": where they sit says nothing of it either.
	whoseOffice = regexp.MustCompile(`(?i)(?:\boffice of the (?:group\s)?(?:ceo|cfo|coo|md|managing director|chief \w+ officer)\b|\b(?:ceo|cfo|coo|md|managing director|chief \w+ officer)(?:['’]?s)?\s+office\b)`)
	// Bank grades: a "VP" at a bank is a middle grade, a manager elsewhere.
	aBank      = regexp.MustCompile(`(?i)\b(?:bank|banking|banque|bankers|maybank|cimb|rhb|hsbc|ocbc|uob|dbs|ambank|citi(?:bank|group)?|barclays|jp\s?morgan|goldman sachs|morgan stanley|standard chartered|deutsche|bnp paribas|nomura|macquarie|ubs|hong leong)\b`)
	bankGrades = map[string]int{"vice president": LevelManager, "vp": LevelManager, "senior vice president": LevelSeniorManager,
		"svp": LevelSeniorManager, "executive vice president": LevelDirector, "evp": LevelDirector}
)

func phrasesOf(levels map[int]string, families map[string]string) []phrase {
	var out []phrase
	for n, ws := range levels {
		for _, w := range strings.Split(ws, "|") {
			out = append(out, phrase{words: w, level: n})
		}
	}
	for f, ws := range families {
		for _, w := range strings.Split(ws, "|") {
			out = append(out, phrase{words: w, value: f})
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if len(out[i].words) != len(out[j].words) {
			return len(out[i].words) > len(out[j].words)
		}
		return out[i].words < out[j].words
	})
	return out
}

// normalTitle is a title in lower case, words only, with spaces around, its
// short forms spelled out and its job words in the singular: "Sr. BA" is a
// senior business analyst, "Sales Execs" a sales executive.
func normalTitle(title string) string {
	t := whoseOffice.ReplaceAllString(forWhom.ReplaceAllString(" "+strings.TrimSpace(title), ""), " ")
	t = strings.ReplaceAll(strings.ToLower(t), "co-founder", "co founder")
	return " " + strings.Join(spelledOut(strings.Fields(nonWord.ReplaceAllString(t, " "))), " ") + " "
}

// findAll marks each phrase found once, longest first, and returns them.
func findAll(title string, phrases []phrase) []phrase {
	t := normalTitle(title)
	var found []phrase
	for _, p := range phrases {
		k := strings.Index(t, " "+p.words+" ")
		if k < 0 {
			continue
		}
		found = append(found, p)
		t = t[:k+1] + strings.Repeat("#", len(p.words)) + t[k+1+len(p.words):]
	}
	return found
}

// TitleLevel is how senior a title says its holder is, LevelIntern to
// LevelTop; ok is false when it does not say ("Recruiter" alone says the job).
func TitleLevel(title string) (level int, ok bool) { return levelAt(title, "") }

// levelAt is TitleLevel at an employer: a bank's grades are its own.
func levelAt(title, employer string) (level int, ok bool) {
	level = -1
	bank := employer != "" && aBank.MatchString(employer)
	for _, p := range findAll(title, levelPhrases) {
		n := p.level
		if grade, graded := bankGrades[p.words]; bank && graded {
			n = grade
		}
		level = max(level, n)
	}
	return level, level >= 0
}

// TitleFamilies is the job function families a title names (none: it does not say).
func TitleFamilies(title string) map[string]bool {
	out := map[string]bool{}
	for _, p := range findAll(title, familyPhrases) {
		if p.value != famNone {
			out[p.value] = true
		}
	}
	return out
}

// Guard factors: how much a candidate's place counts for when their level is
// 2, 3, or 4 and more levels from the job's, and when their job function
// clearly differs (both together multiply).
const (
	levelTwoAway, levelThreeAway, levelFarAway = 0.8, 0.65, 0.5
	otherFunction                              = 0.7
	// leadersFit: general management fits any role from senior manager up
	// (managing people is part of those), and only those.
	leadersFit = LevelSeniorManager
)

// reading is what the guard reads of a title: its level, when it says one,
// and the job functions it names.
type reading struct {
	level    int
	levelled bool
	families map[string]bool
}

func readTitle(title, employer string) reading {
	r := reading{families: TitleFamilies(title)}
	r.level, r.levelled = levelAt(title, employer)
	return r
}

// Guard is what a candidate's place in a job's possible candidates counts
// for (1: in full), from their current title and the job's, and why when
// less ("Far more senior: Managing Director for a SAP FICO Business Analyst
// role"). Either title saying nothing leaves the place as it is.
func Guard(jobTitle, candidateTitle string) (factor float64, why string) {
	jobTitle, candidateTitle = strings.TrimSpace(jobTitle), strings.TrimSpace(candidateTitle)
	if jobTitle == "" || candidateTitle == "" {
		return 1, ""
	}
	factor, differs := readTitle(jobTitle, "").guard(readTitle(candidateTitle, ""))
	if differs == "" {
		return 1, ""
	}
	return factor, differs + ": " + candidateTitle + " for a " + jobTitle + " role"
}

// guard is the rule: what a candidate counts for against the job's title,
// and how they differ from it in a few words ("" when they do not).
func (job reading) guard(cand reading) (factor float64, differs string) {
	factor = 1
	var said []string
	if job.levelled && cand.levelled {
		gap := cand.level - job.level
		switch d := max(gap, -gap); {
		case d >= 4:
			factor *= levelFarAway
		case d == 3:
			factor *= levelThreeAway
		case d == 2:
			factor *= levelTwoAway
		}
		switch {
		case gap >= 4:
			said = append(said, "far more senior")
		case gap >= 2:
			said = append(said, "more senior")
		case gap <= -4:
			said = append(said, "far more junior")
		case gap <= -2:
			said = append(said, "more junior")
		}
	}
	if functionDiffers(job.families, cand.families, job.level, job.levelled, cand.level, cand.levelled) {
		factor *= otherFunction
		said = append(said, "another job function")
	}
	if len(said) == 0 {
		return 1, ""
	}
	return factor, strings.ToUpper(said[0][:1]) + said[0][1:] + strings.Join(append([]string{""}, said[1:]...), " and ")
}

// farDown says the guard pushed someone well down: three or more levels from
// the job, or another job function, not just a step or two. They are never
// alerted about (watch.go), nor among the best of a search for the role.
func farDown(factor float64) bool { return factor > 0 && factor < levelTwoAway }

// functionDiffers: both titles name a function and they share none; general
// management fits a role (or a person) from senior manager up.
func functionDiffers(job, cand map[string]bool, jl int, jok bool, cl int, cok bool) bool {
	if len(job) == 0 || len(cand) == 0 || shareFunction(job, cand) {
		return false
	}
	switch {
	case cand[famGeneral]:
		return !jok || jl < leadersFit
	case job[famGeneral]:
		return !cok || cl < leadersFit
	}
	return true
}

func shareFunction(a, b map[string]bool) bool {
	for f := range a {
		if b[f] {
			return true
		}
	}
	return false
}

// LevelName names a level ("" when unknown).
func LevelName(level int) string { return levelNames[level] }
