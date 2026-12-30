package jobs

// A job as a first message to a candidate may tell of it: what it is and
// where, never whose. Rules only, no AI, so the message is there at once.

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
)

// BlindBrief is a job without its client. What is not known, or could only
// be told by naming the client, is "".
type BlindBrief struct {
	Title  string // the job's title, the client's name taken out
	Client string // what its ad says instead of the client's name ("a leading Malaysian bank")
	Place  string // its town, state or country: never an address
	Setup  string // on-site, hybrid or remote
	Type   string // full-time, contract, ...
}

// BlindBrief is what a message to a candidate may say of a job, for other
// modules; NOT_FOUND when it is missing.
func (m *Module) BlindBrief(ctx context.Context, tx pgx.Tx, jobID string) (BlindBrief, error) {
	q := store.New(tx)
	job, err := getRow(ctx, q, jobID)
	if err != nil {
		return BlindBrief{}, err
	}
	c, err := m.service.clientOf(ctx, tx, jobID)
	if err != nil {
		return BlindBrief{}, err
	}
	ads, err := q.ListJobAds(ctx, jobID)
	if err != nil {
		return BlindBrief{}, err
	}
	out := BlindBrief{
		Title: titleWithoutClient(job.Title, c), Place: placeWithoutClient(said(job.Location), said(job.Country), c),
		Setup: spokenSetups[said(job.WorkArrangement)], Type: spokenTypes[said(job.WorkType)],
	}
	for _, ad := range ads { // newest first
		// The client may have got another name since it was described.
		if d := said(ad.ClientDescription); d != "" && !givesAway(d, c) {
			out.Client = midSentence(d)
			break
		}
	}
	return out, nil
}

// midSentence is a client's description for its place after "with": its first
// sentence, without the full stop, and "a leading bank" for "Leading bank".
func midSentence(description string) string {
	words := strings.Fields(description)
	for i, w := range words {
		bare := strings.TrimRight(w, ".!?")
		if bare != w && !strings.Contains(bare, ".") && !shortened[strings.ToLower(bare)] { // not "U.S." or "approx."
			words = append(words[:i:i], bare)
			break
		}
	}
	d := lowerArticle(strings.Join(words, " "))
	if first, _, more := strings.Cut(strings.ToLower(d), " "); more && describing[first] {
		article := "a "
		if strings.ContainsRune("aeiou", rune(first[0])) {
			article = "an "
		}
		return article + first + d[len(first):]
	}
	return d
}

func said(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}

var (
	spokenSetups = map[string]string{"onsite": "on-site", "hybrid": "hybrid", "remote": "remote"}
	spokenTypes  = map[string]string{
		"full_time": "full-time", "part_time": "part-time", "contract": "contract", "temporary": "temporary", "internship": "internship",
	}
)

// cut stands where the client's name was, until what joined it to the rest
// of the title is taken out too.
const cut = "\x00"

var (
	aloneInBrackets = regexp.MustCompile(`(?i)\s*[(\[]\s*(?:at|for|with|client)?[\s:]*\x00\s*[)\]]`)
	joinedToIt      = regexp.MustCompile(`(?i)(?:\s*[-–—|/,:;@•·]+|\s+(?:at|for|with|in|of|by|from))\s*\x00(\s*(?:$|[-–—|/,:;•·()\[\]]))`)
	afterBracket    = regexp.MustCompile(`([(\[])[\s\-–—|/,:;•·]+`)
	beforeBracket   = regexp.MustCompile(`[\s\-–—|/,:;•·]+([)\]])`)
	emptyBrackets   = regexp.MustCompile(`\s*(?:\(\s*\)|\[\s*\])`)
	spaceBeforeMark = regexp.MustCompile(`\s+([,:;])`)
)

// titleWithoutClient is a job's title with the client's name, and what
// joined it to the rest, taken out: "Finance Manager" from "Finance Manager
// (Maju Foods)", "Maju Foods - Finance Manager" or "Finance Manager at
// Maju"; "" when nothing else is in it.
func titleWithoutClient(title string, c Client) string {
	text := title
	for _, re := range titleNames(c) {
		for range 5 { // a match takes the character after it: "Maju/Maju" needs a second pass
			next := re.ReplaceAllString(text, "${1}"+cut+"${4}")
			if next == text {
				break
			}
			text = next
		}
	}
	if strings.Contains(text, cut) {
		text = aloneInBrackets.ReplaceAllString(text, "")
		text = joinedToIt.ReplaceAllString(text, "$1")
		text = strings.ReplaceAll(text, cut, " ")
		text = afterBracket.ReplaceAllString(text, "$1")
		text = beforeBracket.ReplaceAllString(text, "$1")
		text = emptyBrackets.ReplaceAllString(text, "")
		text = strings.Trim(text, " \t-–—|/,:;@•·")
	}
	return spaceBeforeMark.ReplaceAllString(strings.Join(strings.Fields(text), " "), "$1")
}

// titleNames are what a title may call the client: its names as an ad may
// write them, and the letters it is known by. A word any job may have
// ("Sales" of a client called Sales Contoh) is no name in a title.
func titleNames(c Client) []*regexp.Regexp {
	aJobs := func(s string) bool { return jobWords[strings.ToLower(s)] }
	short := ShortName(c)
	if aJobs(short) {
		short = ""
	}
	var out []*regexp.Regexp
	if re := namesPattern(slices.DeleteFunc(ClientNames(c), aJobs), short); re != nil {
		out = append(out, re)
	}
	if re := lettersPattern(c); re != nil {
		out = append(out, re)
	}
	return out
}

// givesAway reports whether text names the client, or says the letters it is
// known by.
func givesAway(text string, c Client) bool {
	letters := lettersPattern(c)
	return NamesClient(text, c) || letters != nil && letters.MatchString(text)
}

// lettersPattern finds the letters a client is known by, with the groups of
// namesPattern; nil when it has none.
func lettersPattern(c Client) *regexp.Regexp {
	letters := knownBy(c.Name)
	if len(letters) == 0 {
		return nil
	}
	return regexp.MustCompile(`(^|[^\p{L}\p{N}])(` + strings.Join(letters, "|") + `)('s|’s)?($|[^\p{L}\p{N}])`)
}

// knownBy are the letters a client may be called by, as they are written:
// the first letters of its name's words, with and without its legal ending
// and its small words ("HOC" and "HC" for House of Contoh), and letters that
// stand in its name ("XLO" in Kumpulan XLO Berhad).
func knownBy(name string) []string {
	core := coreName(name)
	var out []string
	add := func(l string) {
		if isLetters(l) {
			out = append(out, regexp.QuoteMeta(l))
		}
	}
	for _, s := range []string{name, core} {
		every, capitals := "", ""
		for _, w := range nameWords(s) {
			r, _ := utf8.DecodeRuneInString(w)
			every += string(unicode.ToUpper(r))
			if unicode.IsUpper(r) {
				capitals += string(r)
			}
		}
		add(every)
		add(capitals)
	}
	if core != strings.ToUpper(core) { // else every word of it looks like letters
		for _, w := range nameWords(core) {
			add(w)
		}
	}
	return out
}

func nameWords(s string) []string {
	return strings.FieldsFunc(s, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
}
