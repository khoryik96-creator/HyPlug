package documents

// How much of what a job's description lists a CV says in the lines' own
// words: on average, for everyone compared (LineShares), and line by line
// for the few whose lines are named (LinesSaid).

import (
	"context"
	"maps"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
)

// LineShares says how much of these lines each of these candidates' CVs
// says, on average: of each line, the share of its words the CV has (0 to 1;
// none of them: left out), in the caller's transaction.
func (m *Module) LineShares(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (map[string]float64, error) {
	if len(lines) == 0 || len(candidateIDs) == 0 {
		return map[string]float64{}, nil
	}
	rows, err := store.New(tx).CVLineShares(ctx, store.CVLineSharesParams{Lines: lines, CandidateIds: candidateIDs})
	out := make(map[string]float64, len(rows))
	for _, r := range rows {
		out[r.CandidateID] = float64(r.Share)
	}
	return out, err
}

// LineSaid is the share of a line's words a CV has: Anywhere in it, and
// Together, within a few of its lines (words further apart may each be
// about something else).
type LineSaid struct{ Anywhere, Together float64 }

// span is how many words of a CV a line's words stand together within.
const span = 30

// LinesSaid says of each of these lines (from 0) how much of it each of
// these candidates' CVs says (none: left out; of several CVs, the most), in
// the caller's transaction.
func (m *Module) LinesSaid(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (map[string]map[int]LineSaid, error) {
	out := make(map[string]map[int]LineSaid, len(candidateIDs))
	if len(lines) == 0 || len(candidateIDs) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).CVLineWords(ctx, store.CVLineWordsParams{Lines: lines, CandidateIds: candidateIDs})
	if err != nil {
		return nil, err
	}
	signs, err := m.withSigns(ctx, tx, lines, candidateIDs)
	if err != nil {
		return nil, err
	}
	for from := 0; from < len(rows); {
		first, to := rows[from], from
		var places [][]int32
		for ; to < len(rows) && rows[to].DocumentID == first.DocumentID && rows[to].Line == first.Line; to++ {
			if !signs.missing(rows[to]) {
				places = append(places, rows[to].Places)
			}
		}
		from = to
		if out[first.CandidateID] == nil {
			out[first.CandidateID] = make(map[int]LineSaid, len(lines))
		}
		line, words := int(first.Line)-1, float64(first.Words)
		said := out[first.CandidateID][line]
		said.Anywhere = max(said.Anywhere, float64(len(places))/words)
		said.Together = max(said.Together, float64(together(places))/words)
		out[first.CandidateID][line] = said
	}
	return out, nil
}

// signedWord is a word the text search reads without its signs: "C#", "C++"
// and "C" are one word to it, and ".NET" is the "net" of a net profit.
var signedWord = regexp.MustCompile(`([\p{L}\p{N}]+)(?:#|\+\+)|\B\.(\p{L}+)`)

// signedWords are the lines' words with signs, and the CVs that have each as
// it is written.
type signedWords struct {
	of map[string]string          // of a line and a word without its signs: the word
	in map[string]map[string]bool // of each word: the CVs (document ids)
}

func (m *Module) withSigns(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (signedWords, error) {
	out := signedWords{of: map[string]string{}, in: map[string]map[string]bool{}}
	for i, line := range lines {
		for _, found := range signedWord.FindAllStringSubmatch(strings.ToLower(line), -1) {
			out.of[lineWord(int32(i+1), found[1]+found[2])] = found[0] //nolint:gosec // a few dozen lines
			out.in[found[0]] = map[string]bool{}
		}
	}
	if len(out.in) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).CVsWithWords(ctx, store.CVsWithWordsParams{Words: slices.Collect(maps.Keys(out.in)), CandidateIds: candidateIDs})
	for _, r := range rows {
		out.in[r.Word][r.DocumentID] = true
	}
	return out, err
}

func lineWord(line int32, word string) string { return strconv.Itoa(int(line)) + " " + word }

// missing: the CV has the word, but not with the line's signs.
func (s signedWords) missing(r store.CVLineWordsRow) bool {
	word, signed := s.of[lineWord(r.Line, r.Lexeme)]
	return signed && !s.in[word][r.DocumentID]
}

// together is how many of these words, by the places each has in a CV, stand
// within span words of each other, at most.
func together(places [][]int32) int {
	type at struct {
		place int32
		word  int
	}
	var all []at
	for word, in := range places {
		for _, place := range in {
			all = append(all, at{place, word})
		}
	}
	sort.Slice(all, func(i, j int) bool { return all[i].place < all[j].place })
	most, from := 0, 0
	times := map[int]int{} // each word there is between from and the place looked at
	for _, one := range all {
		times[one.word]++
		for ; one.place-all[from].place >= span; from++ {
			if times[all[from].word]--; times[all[from].word] == 0 {
				delete(times, all[from].word)
			}
		}
		most = max(most, len(times))
	}
	return most
}
