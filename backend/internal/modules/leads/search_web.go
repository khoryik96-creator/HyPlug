package leads

// Making a run's or a search's internet searches, and keeping what they found.
// The searches are made with no transaction open: each is counted first (in
// its own short transaction, within the cap), then asked of the provider
// with its own time limit; one that fails is a warning, not the end of the
// run. What was found is kept in one transaction afterwards.

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// webSearchBudget is the longest a run's internet searches may take
// together (each also has its own limit): what is found by then is kept.
const webSearchBudget = 150 * time.Second

// perQuery is how many results each search asks for (CV Studio's 5, 7, 8).
func perQuery(depth string) int {
	switch depth {
	case DepthQuick:
		return 5
	case DepthThorough:
		return 8
	}
	return 7
}

// webOutcome is what a run's or a search's internet searches gave.
type webOutcome struct {
	hits     []WebHit
	calls    int
	warnings []string
}

// webSearch makes the queries in order, each counted against the cap first
// (and a provider's second search for one query too); after the first
// `cover` queries (one per site asked for) it stops once `enough` hits are
// in. A failed query is a warning; one every query would meet (the key
// refused, the account's searches used up) ends the searching.
func (s *Service) webSearch(ctx context.Context, p authz.Principal, acc searchAccess, queries []string, n, cover, enough int) webOutcome {
	var out webOutcome
	deadline := time.Now().Add(webSearchBudget)
	failed, capped := 0, false
	count := func() bool {
		counted, err := s.useSearch(ctx, p, acc.cap)
		if err != nil {
			out.warnings = append(out.warnings, "A search could not be counted, so it was not made.")
			logx.From(ctx).Error("leads: counting a search", "error", err)
			capped = true
			return false
		}
		if !counted {
			out.warnings = append(out.warnings, "This month's internet searches are used up; only some searches were made.")
			capped = true
			return false
		}
		out.calls++
		return true
	}
	for i, query := range queries {
		if time.Now().After(deadline) {
			out.warnings = append(out.warnings, "The internet search took too long; the results found by then are shown.")
			break
		}
		if !count() {
			break
		}
		hits, err := s.search.Client.Search(ctx, acc.provider, acc.key, query, n, count)
		if err != nil {
			failed++
			if failed <= 2 { // the same reason each time: said twice at most
				out.warnings = append(out.warnings, "A search failed: "+err.Error()+".")
			}
			if IsFatal(err) {
				break // every other search would fail the same way, each counted
			}
			continue
		}
		out.hits = append(out.hits, hits...)
		if capped || (i+1 >= cover && len(out.hits) >= enough) {
			break
		}
	}
	if failed > 2 {
		out.warnings = append(out.warnings, strconv.Itoa(failed)+" searches failed in all.")
	}
	return out
}

// regionOf is the region a query was made for (the first of them it names, as
// whole words: "Niger" is not in "Nigeria", and "Papua New Guinea" is not
// Guinea when both are asked for), else the only region asked for.
func regionOf(query string, regions []string) string {
	q := strings.ToLower(query)
	found := ""
	for _, r := range regions {
		if in := strings.ToLower(r); r != "" && hasWord(q, in) && (found == "" || hasWord(in, strings.ToLower(found))) {
			found = r
		}
	}
	if found != "" {
		return found
	}
	if len(regions) == 1 {
		return regions[0]
	}
	return ""
}

// keepWebResults says, in the caller's transaction, which results are leads
// already (the same ad, or the same company and job title), and keeps them
// for the run or the search, at most limit, best first. Results that are
// one of skip (the run's own results) are left out. It returns how many it kept.
func keepWebResults(ctx context.Context, q *store.Queries, runID, searchID *string, found []WebFound, skip map[string]bool, limit int) (int, error) {
	if err := q.ClearWebResults(ctx, store.ClearWebResultsParams{RunID: runID, SearchID: searchID}); err != nil {
		return 0, err
	}
	kept := 0
	for _, f := range found {
		if kept >= limit {
			break
		}
		var leadID *string
		id, found, err := likeLead(ctx, q, f.URLKey, f.Company, f.Title)
		switch {
		case err != nil:
			return kept, err
		case found:
			if skip[id] {
				continue
			}
			leadID = &id
		}
		if err := q.InsertWebResult(ctx, store.InsertWebResultParams{RunID: runID, SearchID: searchID, Rank: int32(kept), //nolint:gosec // at most 60
			Url: f.URL, UrlKey: f.URLKey, Title: f.Title, CompanyName: f.Company, Location: orNil(f.Location), Snippet: orNil(f.Snippet),
			PostedAt: f.Posted, Relevance: int32(f.Relevance), Why: f.Why, LeadID: leadID, AlreadyLead: leadID != nil}); err != nil { //nolint:gosec // 0-100
			return kept, err
		}
		kept++
	}
	return kept, nil
}

// likeLead is the lead a result is already: the same ad (its key), or the
// same company's same job (never by the job alone when no company is named).
func likeLead(ctx context.Context, q *store.Queries, key, company, title string) (string, bool, error) {
	if company == NoCompany {
		company = "" // matches no lead's company
	}
	id, err := q.LeadLike(ctx, store.LeadLikeParams{UrlKey: &key, Company: company, Title: title})
	if database.IsNoRows(err) {
		return "", false, nil
	}
	return id, err == nil, err
}

// leadOfWebResult is the lead a picked result is: the one it was already,
// the lead its ad or its company's job became meanwhile (another site's
// copy saved, or one saved by hand), or a new one (origin web).
func leadOfWebResult(ctx context.Context, q *store.Queries, r store.LeadWebResult) (id string, created bool, err error) {
	if r.LeadID != nil {
		return *r.LeadID, false, nil
	}
	if id, found, err := likeLead(ctx, q, r.UrlKey, r.CompanyName, r.Title); err != nil || found {
		return id, false, err
	}
	key := r.UrlKey
	id, err = q.InsertWebLead(ctx, store.InsertWebLeadParams{CompanyName: r.CompanyName, Title: r.Title, Location: r.Location,
		Url: &r.Url, UrlKey: &key, PostedAt: r.PostedAt})
	if database.IsNoRows(err) { // its ad is a lead already
		lead, err := q.LeadByURLKey(ctx, &key)
		return lead.ID, false, err
	}
	return id, err == nil, err
}

// webResults are a run's or a search's internet results; one not saved is
// a lead already when its ad or its company's job is one now (not only
// when it was at the search).
func webResults(ctx context.Context, tx pgx.Tx, runID, searchID *string) ([]store.LeadWebResult, error) {
	rows, err := store.New(tx).WebResults(ctx, store.WebResultsParams{RunID: runID, SearchID: searchID})
	out := make([]store.LeadWebResult, len(rows))
	for i, row := range rows {
		out[i] = row.LeadWebResult
		if out[i].SavedAt == nil {
			out[i].LeadID, out[i].AlreadyLead = row.LikeLeadID, row.LikeLeadID != nil
		}
	}
	return out, err
}
