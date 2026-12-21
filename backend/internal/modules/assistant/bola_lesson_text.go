package assistant

// Bola learns (1.243.0): how a lesson's words are cleaned before they are
// kept. A lesson may reach colleagues who may not see what the giver sees, so
// it keeps no one's name, no company, no contact detail and no number at all
// (a lesson about where to look or how to answer never needs a figure). Names
// it knows go (the giver's candidates and clients, their short forms and a
// Chinese given name alone, with no everyday-word exception), and so does
// anything written like a name or a company. Pure functions.

import (
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// LessonNames are the names the giver may see, to take out of a lesson.
type LessonNames struct {
	People    []string // candidates' (and contacts') names
	Companies []string // clients' names
}

// What names become in a lesson.
const (
	lessonPerson  = "a candidate"
	lessonSomeone = "someone"
	lessonClient  = "a client"
)

// numberMark stands for a number while numbers are taken out; a run of them
// becomes one N.
const numberMark = "\uE000"

var (
	// A chat's labels ("Candidate 2") mean someone else in every other chat.
	lessonLabel = regexp.MustCompile(`(?i)\bcandidates?\s+\d+\b`)
	// Percent in any of HyPlug's languages: the number before it goes too.
	lessonPercent = regexp.MustCompile(`(?i)%|％|百分之|\b(percent|per\s?cent|pct|perc|peratus|persen)\b`)
	lessonDigits  = regexp.MustCompile(`\p{Nd}+(?:[.,:/]\p{Nd}+)*`)
	lessonNumWord = regexp.MustCompile(`(?i)\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|` +
		`kosong|sifar|satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh|sebelas|seratus|seribu|sejuta|belas|puluh|ratus|ribu|juta|bilion)\b`)
	// Chinese numerals: a run with one other than 一 alone (一下, 一起 stay).
	lessonHanNum = regexp.MustCompile(`[零〇一二两兩三四五六七八九十百千万萬亿億]*[零〇二两兩三四五六七八九十百千万萬亿億][零〇一二两兩三四五六七八九十百千万萬亿億]*`)
	lessonMarks  = regexp.MustCompile(numberMark + `(?:[\s,.-]*` + numberMark + `)*`)
	// Someone named with a title: "Mr Wong", "Puan Siti Aminah", "王先生".
	// A title that is no everyday word takes the next word whatever its case;
	// one that may be ("miss", "sir") only a capitalised one.
	lessonTitled = regexp.MustCompile(`(\b(?i:mr|mrs|ms|mdm|dr|prof|encik|puan|pn|cik|datuk|dato'?|datin|tan sri)\.?\s+\p{L}[\p{L}\p{M}'’-]*|\b(?:Miss|Madam|Sir|En|Tuan|MISS|SIR)\.?\s+\p{Lu}[\p{L}\p{M}'’-]*)` +
		`(\s+((?i:bin|binti|bt|a/l|a/p)|\p{Lu}[\p{L}\p{M}'’-]*))*`)
	lessonHanTitled = regexp.MustCompile(`\p{Han}(先生|小姐|女士|太太|经理|經理|总监|總監|老板|老闆)`)
	// A company by its legal form: "zenith petroleum sdn bhd".
	lessonLegal = regexp.MustCompile(`(?i)\b(sdn\.?\s*bhd|bhd|berhad|pte\.?\s*ltd|pty\.?\s*ltd|ltd|inc|corp|plc|llc|gmbh)\b\.?`)
	// A word written like a name: a capital and a small letter in it.
	lessonCapRun = regexp.MustCompile(`\p{Lu}[\p{L}\p{M}'’]*\p{Ll}[\p{L}\p{M}'’]*(?:[ \t]+\p{Lu}[\p{L}\p{M}'’]*\p{Ll}[\p{L}\p{M}'’]*)*`)
	lessonSpaces = regexp.MustCompile(`[ \t]+`)
)

// Words before a legal form that are not the company's ("at Zenith Sdn Bhd").
var lessonNotCompany = setOf("at", "the", "to", "from", "for", "with", "of", "in", "on", "and", "or", "by", "di", "ke", "dari", "untuk", "dengan", "dan", "call", "email", "chase", "ask", "tell")

// Words that stay though written like a name: HyPlug's own words, the
// places a lesson points to, days, months, languages and job titles.
var lessonKeep = setOf(
	"hyplug", "bola", "owl", "linkedin", "whatsapp", "outlook", "gmail", "google", "microsoft", "excel", "word", "pdf",
	"cv", "cvs", "resume", "today", "settings", "availability", "experience", "education", "skills", "skill", "notice", "period",
	"candidates", "candidate", "jobs", "job", "companies", "company", "contacts", "contact", "placements", "placement", "leads", "lead",
	"interview", "interviews", "offer", "offers", "placed", "screening", "submitted", "applied", "shortlist", "shortlists", "pipeline",
	"export", "help", "search", "find", "reports", "report", "targets", "forecast", "catch", "up", "home", "notes", "note", "reminder",
	"profile", "summary", "salary", "expected", "current", "languages", "language", "references", "work", "history", "employment",
	"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "isnin", "selasa", "rabu", "khamis", "jumaat", "sabtu", "ahad",
	"january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
	"malaysia", "singapore", "indonesia", "english", "malay", "chinese", "mandarin", "cantonese", "tamil", "bahasa", "melayu",
	"manager", "executive", "engineer", "accountant", "auditor", "director", "assistant", "officer", "analyst", "senior", "junior", "head",
	"finance", "financial", "sales", "marketing", "payroll", "account", "accounts", "operations", "supervisor", "clerk", "admin",
	"administrator", "developer", "designer", "consultant", "specialist", "coordinator", "intern", "trainee", "associate", "chief",
	"general", "human", "resources", "talent", "recruiter", "recruitment", "technician", "warehouse", "logistics", "procurement",
	"purchasing", "quality", "safety", "legal", "software", "data", "business", "customer", "service", "support", "project", "product",
	"credit", "risk", "tax", "audit", "internal", "regional", "country", "branch", "retail",
)

// Words that may begin a sentence: the run after one is looked at alone.
var lessonStarters = setOf(
	"no", "yes", "ok", "okay", "look", "check", "say", "use", "ask", "tell", "give", "open", "please", "the", "it", "its", "she", "he",
	"they", "her", "his", "their", "always", "never", "don't", "dont", "do", "when", "if", "only", "just", "answer", "find", "read",
	"go", "try", "be", "keep", "show", "a", "an", "this", "that", "these", "those", "there", "here", "what", "where", "which", "who",
	"how", "why", "not", "first", "then", "also", "and", "but", "or", "for", "in", "on", "at", "to", "from", "with", "you", "we", "i",
	"my", "our", "your", "is", "are", "was", "were", "has", "have", "had", "should", "would", "could", "can", "will", "shorter",
	"longer", "start", "put", "mention", "list", "write", "reply", "make", "add", "leave", "skip", "stop", "wrong", "right", "correct",
	"sila", "lihat", "semak", "jangan", "dia", "calon", "tolong", "cuba", "jawab", "tanya", "beri", "guna", "ada", "tiada", "bukan",
	"usually", "remember", "both", "most", "some", "every", "each", "all", "many", "more", "less", "better", "best", "instead", "rather",
	"actually", "sorry", "thanks", "thank", "hi", "hello", "important", "because", "since", "after", "before", "until", "unless",
	"though", "although", "send", "call", "email", "she's", "he's", "it's", "that's", "there's", "let", "let's", "need", "must",
	"might", "maybe", "perhaps", "probably", "otherwise", "however", "so", "now", "tomorrow", "yesterday", "again", "too", "very",
	"quite", "same", "other", "another", "nothing", "everything", "anything", "something", "none", "nobody", "everyone", "anyone",
	"good", "great", "fine", "bad", "nice", "using", "based", "by", "as", "about", "over", "under", "within", "without", "into", "per",
	"via", "like", "unlike", "kalau", "jika", "saya", "kami", "kita", "boleh", "perlu", "harus", "dah", "sudah", "belum", "juga",
	"expects", "wants", "prefers", "needs", "asks", "said", "says", "likes", "gets", "works", "lives",
	"lagi", "terima", "maaf", "nanti", "mesti", "untuk", "dari", "dengan", "pada", "selepas", "sebelum", "biasanya",
)

func setOf(words ...string) map[string]bool {
	out := make(map[string]bool, len(words))
	for _, w := range words {
		out[w] = true
	}
	return out
}

// LessonText is a lesson's text as it is kept and given to the AI: no
// contact details or links; the names given, the chat's labels and anything
// written like a name or a company as "a candidate", "someone" or "a client";
// no numbers (each run of them N); at most n characters.
func LessonText(text string, names LessonNames, n int) string {
	text = redact.Scrub(text, redact.Identity{})
	text = lessonLabel.ReplaceAllStringFunc(text, func(m string) string {
		if strings.HasPrefix(strings.ToLower(m), "candidates") {
			return "some candidates"
		}
		return lessonPerson
	})
	text = replaceAll(text, companyForms(names.Companies), lessonClient)
	text = replaceAll(text, personForms(names.People), lessonPerson)
	text = lessonTitled.ReplaceAllString(text, lessonSomeone)
	text = lessonHanTitled.ReplaceAllString(text, lessonSomeone)
	text = withoutLegalNames(text)
	text = withoutNameLike(text)
	text = withoutNumbers(text)
	lines := strings.Split(text, "\n")
	kept := lines[:0]
	for _, l := range lines {
		if l = strings.TrimSpace(lessonSpaces.ReplaceAllString(l, " ")); l != "" {
			kept = append(kept, l)
		}
	}
	return clipRunes(strings.Join(kept, "\n"), n)
}

// withoutNumbers takes every number out: digits, numbers in words (English,
// Malay, Chinese) and percent, each run of them one N.
func withoutNumbers(text string) string {
	text = redact.WithoutAmounts(redact.WithoutMoney(text))
	text = lessonPercent.ReplaceAllString(text, " ")
	text = lessonDigits.ReplaceAllString(text, numberMark)
	text = lessonNumWord.ReplaceAllString(text, numberMark)
	text = lessonHanNum.ReplaceAllString(text, numberMark)
	text = lessonMarks.ReplaceAllString(text, numberMark)
	return strings.ReplaceAll(text, numberMark, "N")
}

// companyForms are a client's names as a lesson may write them: whole, and
// without its legal form, and its first one or two words before it
// ("Zenith Petroleum Sdn Bhd": "Zenith Petroleum", "Zenith").
func companyForms(companies []string) []string {
	var out []string
	for _, c := range companies {
		c = strings.TrimSpace(c)
		out = append(out, c)
		loc := lessonLegal.FindStringIndex(c)
		if loc == nil || loc[0] == 0 {
			if ws := strings.Fields(c); len(ws) > 1 && !lessonKeep[strings.ToLower(ws[0])] {
				out = append(out, ws[0])
			}
			continue
		}
		ws := strings.Fields(strings.TrimSpace(c[:loc[0]]))
		out = append(out, strings.Join(ws, " "))
		if len(ws) > 2 {
			out = append(out, strings.Join(ws[:2], " "))
		}
		if len(ws) > 1 && !lessonKeep[strings.ToLower(ws[0])] {
			out = append(out, ws[0])
		}
	}
	return out
}

// personForms are a person's names as a lesson may write them: whole, each
// two words together and each word, and a Chinese name's given name alone
// ("陈伟明": "伟明").
func personForms(people []string) []string {
	var out []string
	for _, p := range people {
		p = strings.TrimSpace(p)
		out = append(out, p)
		ws := strings.Fields(p)
		for i := range ws {
			out = append(out, ws[i])
			if i+1 < len(ws) {
				out = append(out, ws[i]+" "+ws[i+1])
			}
		}
		if han := strings.Join(ws, ""); allHan(han) && utf8.RuneCountInString(han) >= 3 {
			r := []rune(han)
			out = append(out, string(r[len(r)-2:]))
		}
	}
	return out
}

func allHan(s string) bool {
	for _, r := range s {
		if !unicode.Is(unicode.Han, r) {
			return false
		}
	}
	return s != ""
}

// replaceAll replaces each of the names (longest first, ignoring case) with
// what they become: a Chinese name wherever it is, any other as a whole word
// (its possessive too). A name shorter than 3 letters is left (2 for Chinese).
func replaceAll(text string, names []string, as string) string {
	seen := map[string]bool{}
	var keep []string
	for _, n := range names {
		k := strings.ToLower(strings.TrimSpace(n))
		short := utf8.RuneCountInString(k) < 3 && !(allHan(k) && utf8.RuneCountInString(k) >= 2)
		if k == "" || short || seen[k] {
			continue
		}
		seen[k] = true
		keep = append(keep, k)
	}
	sort.SliceStable(keep, func(i, j int) bool { return utf8.RuneCountInString(keep[i]) > utf8.RuneCountInString(keep[j]) })
	for _, k := range keep {
		var re *regexp.Regexp
		if allHan(strings.ReplaceAll(k, " ", "")) {
			re = regexp.MustCompile(regexp.QuoteMeta(k))
			text = re.ReplaceAllString(text, as)
			continue
		}
		words := strings.Fields(k)
		for i := range words {
			words[i] = regexp.QuoteMeta(words[i])
		}
		re = regexp.MustCompile(`(?i)(^|[^\pL\pN])` + strings.Join(words, `\s+`) + `(?:'s|’s)?($|[^\pL\pN])`)
		for prev := ""; prev != text; { // overlapping matches share a separator: run again
			prev = text
			text = re.ReplaceAllString(text, "${1}"+as+"${2}")
		}
	}
	return text
}

// withoutLegalNames takes out a company written with its legal form: the
// one to three words before "Sdn Bhd", "Berhad", "Pte Ltd" and the like.
func withoutLegalNames(text string) string {
	for {
		loc := lessonLegal.FindStringIndex(text)
		if loc == nil {
			return text
		}
		start := loc[0]
		before := strings.Fields(text[:loc[0]])
		for n := 0; n < 3 && len(before) > 0; n++ {
			w := before[len(before)-1]
			lw := strings.ToLower(strings.Trim(w, ",.;:"))
			if lessonNotCompany[lw] || lessonStarters[lw] || strings.ContainsAny(w, ",.;:") {
				break
			}
			start = strings.LastIndex(text[:start], w)
			before = before[:len(before)-1]
		}
		text = text[:start] + lessonClient + text[loc[1]:]
	}
}

// withoutNameLike takes out words written like a name (a capital and a small
// letter: "Siew Ling", "Grace", "Zenith"), but for HyPlug's own words, days,
// months, languages and job titles, and a common word that begins a sentence
// ("Look", "Usually").
func withoutNameLike(text string) string {
	var b strings.Builder
	last := 0
	for _, loc := range lessonCapRun.FindAllStringIndex(text, -1) {
		if loc[0] > 0 {
			if r, _ := utf8.DecodeLastRuneInString(text[:loc[0]]); unicode.IsLetter(r) || unicode.IsDigit(r) {
				continue
			}
		}
		words := strings.Fields(text[loc[0]:loc[1]])
		lead := ""
		if sentenceStart(text[:loc[0]]) && lessonStarters[strings.ToLower(words[0])] {
			if len(words) == 1 {
				continue
			}
			lead, words = words[0]+" ", words[1:]
		}
		if allKept(words) {
			continue
		}
		b.WriteString(text[last:loc[0]])
		b.WriteString(lead + lessonSomeone)
		last = loc[1]
	}
	b.WriteString(text[last:])
	return b.String()
}

func allKept(words []string) bool {
	for _, w := range words {
		w = strings.TrimSuffix(strings.TrimSuffix(strings.ToLower(w), "'s"), "’s")
		if !lessonKeep[w] && !lessonStarters[w] {
			return false
		}
	}
	return true
}

// sentenceStart reports whether what comes before begins a sentence: nothing,
// or a stop, a colon, a quote or a bracket and spaces.
func sentenceStart(before string) bool {
	t := strings.TrimRight(before, " \t")
	if t == "" {
		return true
	}
	r, _ := utf8.DecodeLastRuneInString(t)
	return strings.ContainsRune(".!?:;\"“'‘(\n-–—", r) || strings.HasSuffix(before, "\n")
}
