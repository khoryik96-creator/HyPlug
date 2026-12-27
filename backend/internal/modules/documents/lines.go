package documents

// How much of what a job asks for a CV says in so many words: on average,
// for everyone compared (LineShares), and line by line for the few whose
// lines are named (LinesSaid). A word is the same in all its forms, and never
// another that only looks like it: app_cv_words (00367) makes both sides'.

import (
	"context"
	"sort"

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
	for from := 0; from < len(rows); {
		first, to := rows[from], from
		var places [][]int32
		for ; to < len(rows) && rows[to].DocumentID == first.DocumentID && rows[to].Line == first.Line; to++ {
			places = append(places, rows[to].Places)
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
