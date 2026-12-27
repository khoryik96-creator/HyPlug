package app

// What search by meaning (the meaning module) reads of candidates and CVs,
// through the candidates and documents modules.

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

type meaningCandidates struct{ candidates *candidates.Module }

func meaningSources(rows []candidates.MeaningSource) []meaning.Source {
	out := make([]meaning.Source, len(rows))
	for i, r := range rows {
		out[i] = meaning.Source{CandidateID: r.ID, CurrentTitle: r.CurrentTitle}
		for _, w := range r.Work {
			out[i].Work = append(out[i].Work, meaning.Work{
				Position: w.Position, Title: w.Title, Description: w.Detail, StartDate: w.StartDate, EndDate: w.EndDate, Current: w.Current,
			})
		}
	}
	return out
}

func (a meaningCandidates) SourcesAfter(ctx context.Context, tx pgx.Tx, cursorID string, limit int) ([]meaning.Source, error) {
	rows, err := a.candidates.MeaningSourcesAfter(ctx, tx, cursorID, limit)
	return meaningSources(rows), err
}

func (a meaningCandidates) Sources(ctx context.Context, tx pgx.Tx, ids []string) ([]meaning.Source, error) {
	rows, err := a.candidates.MeaningSources(ctx, tx, ids)
	return meaningSources(rows), err
}

func (a meaningCandidates) Count(ctx context.Context, tx pgx.Tx) (int, error) {
	return a.candidates.Count(ctx, tx)
}

func (a meaningCandidates) Visible(ctx context.Context, tx pgx.Tx, limit int) ([]string, error) {
	return a.candidates.VisibleIDs(ctx, tx, limit)
}

type meaningCVs struct{ documents *documents.Module }

func (a meaningCVs) NewestCVs(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]meaning.CV, error) {
	found, err := a.documents.NewestCVTexts(ctx, tx, candidateIDs)
	out := make(map[string]meaning.CV, len(found))
	for id, cv := range found {
		out[id] = meaning.CV{DocumentID: cv.DocumentID, Text: cv.Text}
	}
	return out, err
}

func (a meaningCVs) NewestCVKeys(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]meaning.CVKey, error) {
	found, err := a.documents.NewestCVKeys(ctx, tx, candidateIDs)
	out := make(map[string]meaning.CVKey, len(found))
	for id, k := range found {
		out[id] = meaning.CVKey{DocumentID: k.DocumentID, Version: k.Version.UTC().Format(time.RFC3339Nano)}
	}
	return out, err
}

func (a meaningCVs) CandidateOf(ctx context.Context, tx pgx.Tx, documentID string) (string, bool, error) {
	candidateID, source, err := a.documents.DocumentOwner(ctx, tx, documentID)
	if database.IsNoRows(err) || source == "formatted" || !documents.IsCV(source) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	imported, err := a.documents.CameWithImport(ctx, tx, documentID)
	return candidateID, imported, err
}

func (a meaningCVs) SearchCVs(ctx context.Context, tx pgx.Tx, terms []meaning.Term, exclude []string, limit int) ([]meaning.CVHit, error) {
	words := make([]documents.SearchTerm, len(terms))
	for i, t := range terms {
		words[i] = documents.SearchTerm{Text: t.Text, Weight: t.Weight}
	}
	hits, err := a.documents.SearchCVs(ctx, tx, words, exclude, limit)
	out := make([]meaning.CVHit, len(hits))
	for i, h := range hits {
		out[i] = meaning.CVHit{CandidateID: h.CandidateID, Rank: h.Rank, Snippet: h.Snippet}
	}
	return out, err
}

func (a meaningCVs) DocumentExists(ctx context.Context, tx pgx.Tx, documentID string) (bool, error) {
	return a.documents.DocumentExists(ctx, tx, documentID)
}

// candidatesMeaning lets the advanced search rank by meaning.
type candidatesMeaning struct{ meaning *meaning.Module }

func (a candidatesMeaning) Search(ctx context.Context, tx pgx.Tx, p authz.Principal, text string, within []string, limit int) (api.MeaningOutcome, []candidates.MeaningHit, error) {
	res, err := a.meaning.Rank(ctx, tx, p, meaning.Ask{Body: text, Within: within, Limit: limit})
	hits := make([]candidates.MeaningHit, len(res.Found))
	for i, r := range res.Found {
		hits[i] = candidates.MeaningHit{CandidateID: r.CandidateID, Why: r.Why}
	}
	return res.Outcome, hits, err
}

// matchingMeaning finds a job's possible candidates by meaning.
type matchingMeaning struct{ meaning *meaning.Module }

func (a matchingMeaning) ForJob(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, exclude []string,
	words []matching.CVHit, limit int,
) (matching.MeaningFound, error) {
	res, err := a.meaning.Rank(ctx, tx, p, meaning.Ask{
		Title: jobTitle(title, text), Body: text, Exclude: exclude, Words: meaningHits(words), Limit: limit, Everyone: limit == 0,
	})
	return foundByMeaning(res), err
}

// jobTitle is a job's title, else its text's first line: read as a job, never as a typed search.
func jobTitle(title, text string) string {
	if strings.TrimSpace(title) == "" {
		title, _, _ = strings.Cut(strings.TrimSpace(text), "\n")
	}
	return title
}

func meaningHits(words []matching.CVHit) []meaning.CVHit {
	hits := make([]meaning.CVHit, len(words))
	for i, w := range words {
		hits[i] = meaning.CVHit{CandidateID: w.CandidateID, Rank: w.Rank, Snippet: w.Snippet}
	}
	return hits
}

func foundByMeaning(res meaning.Result) matching.MeaningFound {
	found := matching.MeaningFound{
		Outcome: res.Outcome, Space: res.Space, Lines: res.Lines, Matches: make([]matching.MeaningMatch, len(res.Found)), NotMatched: map[string]bool{},
	}
	for i, r := range res.Found {
		found.Matches[i] = matching.MeaningMatch{
			CandidateID: r.CandidateID, Score: r.Score, Why: r.Why, Signals: matching.MeaningSignals(r.Signals), Below: r.Below,
		}
	}
	for _, id := range res.NotMatched {
		found.NotMatched[id] = true
	}
	return found
}

// ForJobAmong reads only these candidates for a job: a new profile against the open jobs (1.252.0).
func (a matchingMeaning) ForJobAmong(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, among []string) (matching.MeaningFound, error) {
	res, err := a.meaning.Rank(ctx, tx, p, meaning.Ask{Title: jobTitle(title, text), Body: text, Within: among, Limit: len(among)})
	return foundByMeaning(res), err
}

// Compare compares these candidates with a job, those judged not to match too.
func (a matchingMeaning) Compare(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, words []matching.CVHit, among []string) (matching.MeaningFound, error) {
	res, err := a.meaning.Rank(ctx, tx, p, meaning.Ask{Title: jobTitle(title, text), Body: text, Words: meaningHits(words), Within: among, Everyone: true, Limit: len(among)})
	return foundByMeaning(res), err
}

// Each is how near each of these candidates' CVs comes to each thing of a list.
func (a matchingMeaning) Each(ctx context.Context, tx pgx.Tx, p authz.Principal, list, among []string) (map[string][]float64, bool, error) {
	return a.meaning.Each(ctx, tx, p, list, among)
}

// Near is how near each of these candidates' work is to a text.
func (a matchingMeaning) Near(ctx context.Context, tx pgx.Tx, p authz.Principal, text string, among []string) (map[string]float64, bool, error) {
	return a.meaning.Near(ctx, tx, p, text, among)
}

// Vectors is how the model reads a job and these candidates.
func (a matchingMeaning) Vectors(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, among []string) ([]float32, map[string][]float32, error) {
	return a.meaning.Vectors(ctx, tx, p, jobTitle(title, text), text, among)
}

// Along is how far these candidates lie along a direction among the model's numbers.
func (a matchingMeaning) Along(ctx context.Context, tx pgx.Tx, space string, direction []float32, among []string) (map[string]float64, error) {
	return a.meaning.Along(ctx, tx, space, direction, among)
}

// ForRole reads only these candidates for a role a search is for, read as
// the same words typed in a search by meaning are (1.254.8).
func (a matchingMeaning) ForRole(ctx context.Context, tx pgx.Tx, p authz.Principal, role string, among []string) (matching.MeaningFound, error) {
	res, err := a.meaning.Rank(ctx, tx, p, meaning.Ask{Body: role, Within: among, Limit: len(among)})
	return foundByMeaning(res), err
}
