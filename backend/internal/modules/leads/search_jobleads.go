package leads

// Job leads › Find on JobStreet (was Search the internet): a job title or a company, and a place,
// searched through the company's provider (lead_search.run, a core job that
// searches with no transaction open). The results stay with the search until
// a recruiter saves the ones they pick (each a lead, origin web).

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// SearchView is a Job leads search with, when asked for, its results.
type SearchView struct {
	Search  store.LeadSearch
	Results []store.LeadWebResult // nil: not asked for
}

const oneSearchGoing = "lead_search_one_going_idx"

// searchPortals are the sites a Job leads search looks on (Find on JobStreet,
// 1.164.0): JobStreet's ad pages only. LinkedIn's jobs come through the
// companion (Find on LinkedIn); another site is added here when it is wanted.
var searchPortals = []string{PortalJobStreet}

// searchResultLimit is how many results a Job leads search keeps.
const searchResultLimit = 40

func searchBusy(field, id string) error {
	err := apperr.New(api.ErrorCodeLEADRUNBUSY, "Your last internet search or Lead finder run is still going; wait for it to finish.")
	if id != "" {
		err = err.WithDetail(field, id)
	}
	return err
}

// goingFor refuses a new search or run while the caller has one going.
func goingFor(ctx context.Context, q *store.Queries) error {
	if err := q.LockGoing(ctx); err != nil { // a run and a search started at once: one waits, then sees the other
		return err
	}
	if id, err := q.GoingSearch(ctx); err == nil {
		return searchBusy("searchId", id)
	} else if !database.IsNoRows(err) {
		return err
	}
	if id, err := q.GoingRun(ctx); err == nil {
		return searchBusy("runId", id)
	} else if !database.IsNoRows(err) {
		return err
	}
	return nil
}

// CreateSearch starts a Job leads search of the internet.
func (s *Service) CreateSearch(ctx context.Context, p authz.Principal, query, region string) (SearchView, error) {
	query, region = squeeze(query), squeeze(region)
	var errs apperr.FieldErrors
	if len([]rune(query)) < 2 || len([]rune(query)) > 200 {
		errs.Add("query", "type a job title or a company (2 to 200 letters)")
	}
	if len([]rune(region)) > 60 {
		errs.Add("region", "must be at most 60 letters")
	}
	if err := errs.Err(); err != nil {
		return SearchView{}, err
	}
	var out SearchView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := goingFor(ctx, q); err != nil {
			return err
		}
		set, err := setting(ctx, q)
		if err != nil {
			return err
		}
		if !isSearchAPI(set.Provider) {
			return errSearchOff(set.Provider)
		}
		if used, err := q.SearchesUsed(ctx, s.month(time.Now())); err != nil {
			return err
		} else if used >= set.MonthlyCap {
			return limitReached(int(set.MonthlyCap))
		}
		if err := q.DeleteOldSearches(ctx); err != nil {
			return err
		}
		row, err := q.InsertSearch(ctx, store.InsertSearchParams{Query: query, Region: orNil(region)})
		if database.IsUniqueViolation(err, oneSearchGoing) {
			return searchBusy("searchId", "")
		}
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindLeadSearchRun, api.LeadSearchRunJob{SearchId: row.ID}); err != nil {
			return err
		}
		out = SearchView{Search: row}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_search.created", EntityType: "lead_search", EntityID: row.ID,
			Changes: map[string]any{"query": query, "region": region, "provider": set.Provider}})
	})
	return out, err
}

// Search returns one Job leads search with its results.
func (s *Service) Search(ctx context.Context, p authz.Principal, id string) (SearchView, error) {
	var out SearchView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = searchIn(ctx, tx, id)
		return err
	})
	return out, err
}

func searchIn(ctx context.Context, tx pgx.Tx, id string) (SearchView, error) {
	row, err := store.New(tx).GetSearch(ctx, id)
	if database.IsNoRows(err) {
		return SearchView{}, apperr.NotFound("internet search")
	}
	if err != nil {
		return SearchView{}, err
	}
	results, err := webResults(ctx, tx, nil, &id)
	if results == nil {
		results = []store.LeadWebResult{}
	}
	return SearchView{Search: row, Results: results}, err
}

// SaveSearchResults saves picked results as leads (origin web); a result
// that is a lead already is left as it is.
func (s *Service) SaveSearchResults(ctx context.Context, p authz.Principal, id string, resultIDs []string) (SearchView, error) {
	var out SearchView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.GetSearch(ctx, id); database.IsNoRows(err) {
			return apperr.NotFound("internet search")
		} else if err != nil {
			return err
		}
		picked, err := q.WebResultsByID(ctx, store.WebResultsByIDParams{Ids: resultIDs, SearchID: &id})
		if err != nil {
			return err
		}
		for _, r := range picked {
			if r.SavedAt != nil || r.AlreadyLead {
				continue
			}
			leadID, created, err := leadOfWebResult(ctx, q, r)
			if err != nil {
				return err
			}
			if err := q.SaveWebResult(ctx, store.SaveWebResultParams{ID: r.ID, LeadID: &leadID}); err != nil {
				return err
			}
			if created {
				if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.created", EntityType: "job_lead", EntityID: leadID,
					Changes: map[string]any{"companyName": r.CompanyName, "title": r.Title, "origin": OriginWeb, "searchId": id}}); err != nil {
					return err
				}
			}
		}
		out, err = searchIn(ctx, tx, id)
		return err
	})
	return out, err
}

// runLeadSearch handles lead_search.run, with no transaction open while it
// searches: the search is marked running, the provider asked, and what it
// found kept.
func (s *Service) runLeadSearch(ctx context.Context, job jobqueue.Job) error {
	var payload api.LeadSearchRunJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	p := authz.System(job.TenantID)
	var row store.LeadSearch
	var acc searchAccess
	var ok bool
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		row, err = store.New(tx).StartSearch(ctx, payload.SearchId)
		if database.IsNoRows(err) {
			return nil // finished, or gone
		}
		if err != nil {
			return err
		}
		acc, ok, err = s.searchAccessIn(ctx, tx, job.TenantID)
		return err
	})
	if err != nil {
		if ae, isApp := apperr.As(err); isApp {
			return s.endSearch(ctx, p, payload.SearchId, "", nil, webOutcome{}, ae.Message)
		}
		return err
	}
	if row.ID == "" {
		return nil
	}
	if !ok {
		return s.endSearch(ctx, p, row.ID, "", nil, webOutcome{}, "Internet search was turned off before this search ran.")
	}
	regions := []string{}
	if row.Region != nil {
		regions = append(regions, *row.Region)
	}
	queries := WebQueries(searchPortals, []string{row.Query}, regions, row.Query, FinderFilters{}, len(searchPortals))
	got := s.webSearch(ctx, p, acc, queries, 10, len(queries), searchResultLimit) // 10: the most a provider gives per search
	at := time.Now()
	found := KeepWebHits(got.hits, searchPortals, []string{row.Query}, regions, SearchScorer(row.Query, strings.Join(regions, ""), at), at)
	failure := ""
	if len(found) == 0 && got.calls > 0 && len(got.hits) == 0 && len(got.warnings) > 0 {
		failure = strings.TrimPrefix(got.warnings[0], "A search failed: ")
	}
	return s.endSearch(ctx, p, row.ID, acc.provider, found, got, failure)
}

// errSearchEnded: the search ended meanwhile (it failed, or is gone): what
// was found is not kept on it.
var errSearchEnded = errors.New("the search ended meanwhile")

// endSearch keeps a search's results and ends it: done, or failed (why).
// provider is the one it searched with (not the one in use by now).
func (s *Service) endSearch(ctx context.Context, p authz.Principal, id, provider string, found []WebFound, got webOutcome, failure string) error {
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		kept, err := keepWebResults(ctx, q, nil, &id, found, nil, searchResultLimit)
		if err != nil {
			return err
		}
		status, why := "done", (*string)(nil)
		if failure != "" {
			status, why = "failed", &failure
		}
		var searchedWith *string
		if got.calls > 0 && isSearchAPI(provider) {
			searchedWith = &provider
		}
		warnings := got.warnings
		if warnings == nil {
			warnings = []string{}
		}
		n, err := q.FinishSearch(ctx, store.FinishSearchParams{ID: id, Status: status, Provider: searchedWith, Warnings: warnings, Error: why,
			SearchCalls: int32(got.calls), Found: int32(kept)}) //nolint:gosec // small numbers
		if err != nil {
			return err
		}
		if n == 0 {
			return errSearchEnded // its results just kept are rolled back
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_search.finished", EntityType: "lead_search", EntityID: id,
			Changes: map[string]any{"status": status, "searches": got.calls, "found": kept}})
	})
	if errors.Is(err, errSearchEnded) {
		return nil
	}
	return err
}

// searchJobDied marks a search that ended without finishing as failed.
func searchJobDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.LeadSearchRunJob
	if err := job.Decode(&payload); err != nil {
		return nil //nolint:nilerr // an unreadable job names no search
	}
	why := "The search stopped before it finished. Try again."
	_, err := store.New(tx).FinishSearch(ctx, store.FinishSearchParams{ID: payload.SearchId, Status: "failed", Warnings: []string{}, Error: &why})
	return err
}
