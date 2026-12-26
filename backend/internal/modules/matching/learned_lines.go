package matching

// What a job's description lists, line by line, and how much of it a CV says
// in the lines' own words: one of the numbers people are compared by
// (learned.go), and the line named when an expected score says why, as the
// AI's reasons do ("CV says little on ...").

import (
	"context"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

const (
	namedFor = 2 * maxSuggestions // whose lines are named: those a page may show

	namedWords  = 3    // with fewer words of its own a line is covered only by all of them
	namedMost   = 0.7  // else a CV that covers it has at least this share of them, together,
	namedLeast  = 0.15 // ... and one that says little on it at most this, anywhere,
	namedUsual  = 0.35 // ... while those listed have this much of it on average
	namedLength = 90   // characters of it shown
)

// notNamed are lines that sharing words does not settle: how many years, a
// degree, a number of people, or what someone is like.
var notNamed = regexp.MustCompile(`(?i)(?:^|[\s(])\d[\d,.]*[+%]?(?:$|[\s),.;:-])|removed\]|\b(?:degree|bachelor\w*|master[’']?s|diploma|minimum|years?|yrs|` +
	`phd|mba|communicat\w+|interpersonal|flexib\w+|willing\w*|ability|able|attitude|motivat\w+|passion\w*|pressure|multi-?task\w*|` +
	`organi[sz]ed|detail\w*|confidential\w*|ethic\w*|leadership|players?|mindset)\b`)

// LineSaid is the share of a line's words a CV has: Anywhere in it, and
// Together, close to each other.
type LineSaid struct{ Anywhere, Together float64 }

// inOwnWords is each line without the words every job description uses, as
// it is written otherwise (".NET" is not "net"): what is left ("": nothing)
// says what the line asks for.
func inOwnWords(lines []string) []string {
	out := make([]string, len(lines))
	for i, line := range lines {
		if ownWords(line) > 0 {
			out[i] = strings.Join(strings.Fields(wordRe.ReplaceAllStringFunc(line, func(w string) string {
				if itsOwn(w) {
					return w
				}
				return " "
			})), " ")
		}
	}
	return out
}

// ownWords is how many words a line has that not every job description uses.
func ownWords(line string) (n int) {
	for _, w := range wordRe.FindAllString(line, -1) {
		if itsOwn(w) {
			n++
		}
	}
	return n
}

// itsOwn is such a word; "IT", in capitals, is one too.
func itsOwn(w string) bool {
	w = strings.Trim(w, "./-&")
	return w == "IT" || useful(token{raw: w, lower: strings.ToLower(w)})
}

// linesSaid is how much of the lines a job's description lists these
// candidates' CVs say, on average (nil: it lists nothing to go by).
func (s *Service) linesSaid(ctx context.Context, tx pgx.Tx, lines, ids []string) (said map[string]float64, err error) {
	if own := inOwnWords(lines); strings.Join(own, "") != "" {
		said, err = s.deps.CVs.LineShares(ctx, tx, own, ids)
	}
	return said, err
}

// linesOf names what a CV has of a job's description, and has not: of its
// key requirements, once the AI listed them (key); else two of its lines,
// the one the CV covers most clearly, and the one it says little on though
// the others' do ("": none).
type linesOf struct {
	most, least string
	key         keyNamed
}

// covered is how a reason says it: for them, against them, and what is true
// of them however much it weighs ("": nothing).
func (l linesOf) covered() (covers, less, littleOn string) {
	covers, less = "CV covers what the job asks for", "CV covers less of what the job asks for"
	if l.key.of > 0 {
		if named := l.key.speaksFor(); named != "" {
			covers = named
			if l.key.lacking != "" {
				littleOn = "CV doesn't name “" + l.key.lacking + "”"
			}
		}
		if few := l.key.speaksAgainst(); few != "" {
			less = few
		}
		return covers, less, littleOn
	}
	if l.most != "" {
		covers += ", such as “" + l.most + "”"
	}
	if l.least != "" {
		littleOn = "CV says little on “" + l.least + "”"
		less = littleOn
	}
	return covers, less, littleOn
}

// namedLines names each of these candidates' lines, beside each other: of
// the job's key requirements, or else of what its description lists.
func (s *Service) namedLines(ctx context.Context, tx pgx.Tx, lines []string, key inKey, ids []string) (map[string]linesOf, error) {
	out := make(map[string]linesOf, len(ids))
	if len(key.list) > 0 {
		named, err := s.namedKey(ctx, tx, key, ids)
		for id, one := range named {
			out[id] = linesOf{key: one}
		}
		return out, err
	}
	own := inOwnWords(lines)
	if strings.Join(own, "") == "" || len(ids) == 0 {
		return out, nil
	}
	said, err := s.deps.CVs.LinesSaid(ctx, tx, own, ids)
	if err != nil {
		return nil, err
	}
	return nameLines(lines, own, said, ids), nil
}

func nameLines(lines, own []string, said map[string]map[int]LineSaid, ids []string) map[string]linesOf {
	usual := make([]LineSaid, len(lines)) // of each line, what those listed have of it on average
	enough := make([]float64, len(lines)) // what covers it (0: never named)
	for i, line := range lines {
		for _, id := range ids {
			usual[i].Anywhere += said[id][i].Anywhere / float64(len(ids))
			usual[i].Together += said[id][i].Together / float64(len(ids))
		}
		switch words := ownWords(own[i]); {
		case words == 0 || notNamed.MatchString(line):
		case words < namedWords:
			enough[i] = 1
		default:
			enough[i] = namedMost
		}
	}
	out := make(map[string]linesOf, len(ids))
	for _, id := range ids {
		var named linesOf
		most, least := 0.0, 0.0
		speaks := false // of the job at all: a CV in another language says little on every line
		for i, line := range lines {
			has := said[id][i]
			speaks = speaks || has.Anywhere >= namedUsual
			if enough[i] == 0 {
				continue
			}
			// What they have that the others have less of says most about them.
			if by := 2*has.Together - usual[i].Together; has.Together >= enough[i] && by > most {
				most, named.most = by, line
			}
			if by := usual[i].Anywhere - has.Anywhere; has.Anywhere <= namedLeast && usual[i].Anywhere >= namedUsual && by > least {
				least, named.least = by, line
			}
		}
		if !speaks {
			named.least = ""
		}
		out[id] = linesOf{most: shortLine(named.most), least: shortLine(named.least)}
	}
	return out
}

// shortLine is a line as a reason names it, cut at a word.
func shortLine(line string) string {
	line = strings.TrimRight(strings.TrimSpace(line), " .;:,")
	r := []rune(line)
	if len(r) <= namedLength {
		return line
	}
	cut := string(r[:namedLength])
	if at := strings.LastIndexByte(cut, ' '); at > 0 {
		cut = cut[:at]
	}
	return strings.TrimRight(cut, " .;:,-–&/(") + "…"
}
