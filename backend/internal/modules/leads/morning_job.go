package leads

// lead_morning.search (1.179.0): the morning search, in the Go worker, with no
// transaction open while it searches. JobStreet is searched for each title
// (one search each, counted against the cap); every ad kept becomes a lead
// (origin web) unless it is one already, and the day's search is ended.

import (
	"context"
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

// morningKeeps is the most ads one morning search makes leads of.
const morningKeeps = 40

// anyTitleScorer keeps an ad that one of the titles keeps, at its best relevance.
func anyTitleScorer(titles []string, region string, now time.Time) Scorer {
	scorers := make([]Scorer, len(titles))
	for i, t := range titles {
		scorers[i] = SearchScorer(t, region, now)
	}
	return func(ad FinderAd) (int, []string, bool) {
		best, bestWhy, kept := 0, []string(nil), false
		for _, sc := range scorers {
			if r, why, ok := sc(ad); ok && (!kept || r > best) {
				best, bestWhy, kept = r, why, true
			}
		}
		return best, bestWhy, kept
	}
}

func (s *Service) runMorning(ctx context.Context, job jobqueue.Job) error {
	var payload api.LeadMorningSearchJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	day := payload.Day.Time
	p := authz.System(job.TenantID)
	var row store.LeadMorning
	var acc searchAccess
	var ok bool
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		row, err = store.New(tx).StartMorning(ctx, day)
		if database.IsNoRows(err) {
			return nil // ended already
		}
		if err != nil {
			return err
		}
		acc, ok, err = s.searchAccessIn(ctx, tx, job.TenantID)
		return err
	})
	if err != nil {
		if ae, isApp := apperr.As(err); isApp {
			return s.endMorning(ctx, p, day, nil, webOutcome{}, ae.Message)
		}
		return err
	}
	if row.Day.IsZero() {
		return nil
	}
	if !ok {
		return s.endMorning(ctx, p, day, nil, webOutcome{}, "Internet search was turned off before the morning search ran.")
	}
	regions := []string{row.Region}
	queries := WebQueries(searchPortals, row.Titles, regions, "", FinderFilters{}, len(row.Titles)*len(searchPortals))
	got := s.webSearch(ctx, p, acc, queries, 10, len(queries), morningKeeps*2)
	at := time.Now()
	found := KeepWebHits(got.hits, searchPortals, row.Titles, regions, anyTitleScorer(row.Titles, row.Region, at), at)
	failure := ""
	if len(found) == 0 && got.calls > 0 && len(got.hits) == 0 && len(got.warnings) > 0 {
		failure = strings.TrimPrefix(got.warnings[0], "A search failed: ")
	}
	return s.endMorning(ctx, p, day, found, got, failure)
}

// endMorning makes leads of what was found and ends the day's search: done, or failed (why).
func (s *Service) endMorning(ctx context.Context, p authz.Principal, day time.Time, found []WebFound, got webOutcome, failure string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		added := 0
		for i, f := range found {
			if i >= morningKeeps {
				break
			}
			leadID, created, err := leadOfWebResult(ctx, q, store.LeadWebResult{UrlKey: f.URLKey, CompanyName: f.Company, Title: f.Title,
				Location: orNil(f.Location), Url: f.URL, PostedAt: f.Posted})
			if err != nil {
				return err
			}
			if created {
				added++
				if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.created", EntityType: "job_lead", EntityID: leadID,
					Changes: map[string]any{"companyName": f.Company, "title": f.Title, "origin": OriginWeb, "morningSearch": day.Format(time.DateOnly)}}); err != nil {
					return err
				}
			}
		}
		status, why := "done", (*string)(nil)
		if failure != "" {
			status, why = "failed", &failure
		}
		warnings := got.warnings
		if warnings == nil {
			warnings = []string{}
		}
		n, err := q.FinishMorning(ctx, store.FinishMorningParams{Day: day, Status: status, SearchCalls: int32(got.calls), //nolint:gosec // small numbers
			Found: int32(min(len(found), morningKeeps)), Added: int32(added), Warnings: warnings, Error: why}) //nolint:gosec // at most 40
		if err != nil || n == 0 {
			return err // n == 0: it ended meanwhile; the leads made stay
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_morning.finished", EntityType: "lead_morning", EntityID: day.Format(time.DateOnly),
			Changes: map[string]any{"status": status, "searches": got.calls, "found": len(found), "added": added}})
	})
}

// morningDied marks a morning search that ended without finishing as failed.
func morningDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.LeadMorningSearchJob
	if err := job.Decode(&payload); err != nil {
		return nil //nolint:nilerr // an unreadable job names no day
	}
	why := "The morning search stopped before it finished."
	_, err := store.New(tx).FinishMorning(ctx, store.FinishMorningParams{Day: payload.Day.Time, Status: "failed", Warnings: []string{}, Error: &why})
	return err
}
