package documents

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// Exported is a document as it goes into a copy of a candidate's data: what
// it is and the text read from it (the file itself stays in the app).
// SalaryWithheld: a formatted CV made with the salary, whose text is left
// out for a user who may not see salaries.
type Exported struct {
	FileName, Source, Status string
	Text                     *string
	SalaryWithheld           bool
	UploadedAt               time.Time
}

// ForExport returns a candidate's documents with their text, newest first,
// in the caller's transaction. The text of a formatted CV made with the
// salary goes only to a user who may see salaries, and is then counted as
// a salary shown.
func (m *Module) ForExport(ctx context.Context, tx pgx.Tx, candidateID string) ([]Exported, error) {
	rows, err := store.New(tx).ListDocumentTexts(ctx, candidateID)
	if err != nil {
		return nil, err
	}
	out := make([]Exported, len(rows))
	var may *bool // whether the user may see salaries, asked once
	shown := false
	for i, r := range rows {
		out[i] = Exported{FileName: r.FileName, Source: r.Source, Status: r.Status, Text: r.ExtractedText, UploadedAt: r.CreatedAt}
		salary, err := m.service.includesSalary(ctx, tx, r.ID, r.Source)
		if err != nil {
			return nil, err
		}
		if !salary || r.ExtractedText == nil {
			continue
		}
		if may == nil {
			v, err := store.New(tx).MaySeeSalary(ctx)
			if err != nil {
				return nil, err
			}
			may = &v
		}
		if *may {
			shown = true
		} else {
			out[i].Text, out[i].SalaryWithheld = nil, true
		}
	}
	if shown {
		return out, salaryview.In(ctx, tx, m.service.salaryViews, salaryview.CV, candidateID)
	}
	return out, nil
}

// CVHit is a candidate whose CV shares words with a text.
type CVHit struct {
	CandidateID string
	Rank        float64 // 0 to 1, for ordering
	Snippet     string  // where the CV has the words, marked [[like this]]
}

// SearchTerm is a word or phrase to look for in CVs, with how much it counts.
type SearchTerm struct {
	Text   string
	Weight float32
}

// SearchCVs returns the candidates whose CVs (not formatted ones) best match
// the weighted terms (each weighed again by how rare it is in the company's
// CVs), best first, at most limit, leaving out exclude, in the caller's
// transaction (so only candidates the user may see).
func (m *Module) SearchCVs(ctx context.Context, tx pgx.Tx, terms []SearchTerm, exclude []string, limit int) ([]CVHit, error) {
	if exclude == nil {
		exclude = []string{}
	}
	words, weights := termArrays(terms)
	rows, err := store.New(tx).SearchCVs(ctx, store.SearchCVsParams{Terms: words, Weights: weights, Exclude: exclude, RowLimit: int32(min(max(limit, 1), 200))}) //nolint:gosec // capped
	out := make([]CVHit, len(rows))
	for i, r := range rows {
		out[i] = CVHit{CandidateID: r.CandidateID, Rank: float64(r.Rank), Snippet: r.Snippet}
	}
	return out, err
}

// WordRanks says how much of the weighted terms' worth each of these
// candidates' CVs has, ranked as SearchCVs ranks them (0 to 1; no match:
// left out), in the caller's transaction.
func (m *Module) WordRanks(ctx context.Context, tx pgx.Tx, terms []SearchTerm, candidateIDs []string) (map[string]float64, error) {
	if len(terms) == 0 || len(candidateIDs) == 0 {
		return map[string]float64{}, nil
	}
	words, weights := termArrays(terms)
	rows, err := store.New(tx).CVWordRanks(ctx, store.CVWordRanksParams{Terms: words, Weights: weights, CandidateIds: candidateIDs})
	out := make(map[string]float64, len(rows))
	for _, r := range rows {
		out[r.CandidateID] = float64(r.Rank)
	}
	return out, err
}

func termArrays(terms []SearchTerm) (words []string, weights []float32) {
	words, weights = make([]string, len(terms)), make([]float32, len(terms))
	for i, t := range terms {
		words[i], weights[i] = t.Text, t.Weight
	}
	return words, weights
}

// WhenTextRead registers what runs when a candidate's CV has been read
// (called by internal/app once every module exists).
func (m *Module) WhenTextRead(hooks ...TextReadHook) { m.service.whenRead = hooks }

// WhenReadDone registers what runs when reading a document has ended.
func (m *Module) WhenReadDone(hooks ...ReadDoneHook) { m.service.whenDone = hooks }

// WhenCVBinned registers what runs when a candidate's CV is moved to the Bin or back.
func (m *Module) WhenCVBinned(hooks ...CVBinnedHook) { m.service.whenBinned = hooks }

// FormattedGoingHook runs before a formatted CV is deleted for good, in the
// same transaction: what is known by its id goes with it.
type FormattedGoingHook func(ctx context.Context, tx pgx.Tx, documentID string) error

// WhenFormattedGoes registers it.
func (m *Module) WhenFormattedGoes(hook FormattedGoingHook) { m.service.whenGoing = hook }

// UseAI lets the AI fill in what the rules leave empty when reading CVs,
// while ai allows it, and records what it used there.
func (m *Module) UseAI(ai AIAllowance) { m.service.ai = ai }

// HiddenReferenceFiles is how many reference files of a candidate's the
// transaction's user may not see (they may not read sensitive notes), so a
// copy of the candidate's data can say what it leaves out.
func (m *Module) HiddenReferenceFiles(ctx context.Context, tx pgx.Tx, candidateID string) (int, error) {
	n, err := store.New(tx).HiddenReferenceFiles(ctx, candidateID)
	return int(n), err
}
