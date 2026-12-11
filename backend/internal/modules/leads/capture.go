package leads

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// CapturedAd is a job ad the LinkedIn companion read in a recruiter's own
// browser, on their click (the server never reads LinkedIn).
type CapturedAd struct {
	URL, CompanyName, Title string
	Location, AdText        *string
	CompanyPage             *string // the company's LinkedIn page the ad named (1.169.0), checked by checkCapture
	PostedAt                *time.Time
}

// Capture saves an ad the companion read. The ad's address names it: an ad
// saved already (by hand, from a source, or read before) keeps its lead and
// gets the text and details it lacked (created false); a new one is added,
// from LinkedIn for a LinkedIn job, else as saved by hand.
func (s *Service) Capture(ctx context.Context, p authz.Principal, in CapturedAd) (LeadView, bool, error) {
	link, key, errs := checkCapture(&in)
	if err := errs.Err(); err != nil {
		return LeadView{}, false, err
	}
	var out LeadView
	created := false
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, isNew, err := storeCapture(ctx, tx, q, in, link, key, false)
		if err != nil {
			return err
		}
		created = isNew
		if isNew {
			out = LeadView{Lead: row}
		} else if out, err = view(ctx, q, row.ID); err != nil {
			return err
		}
		return s.withPages(ctx, tx, []*LeadView{&out}) // a lead saved before may be linked to a company
	})
	return out, created, err
}

// checkCapture tidies an ad the companion read and checks it: its address as
// kept (a LinkedIn job as its plain address) and the key naming the ad.
func checkCapture(in *CapturedAd) (link, key *string, errs apperr.FieldErrors) {
	in.CompanyName, in.Title = strings.Join(strings.Fields(in.CompanyName), " "), strings.Join(strings.Fields(in.Title), " ")
	in.Location = trimmed(in.Location)
	in.CompanyPage = companyPageOf(in.CompanyPage) // not a LinkedIn company page: left out
	if in.CompanyName == "" {
		errs.Add("companyName", "is required")
	}
	if in.Title == "" {
		errs.Add("title", "is required")
	}
	link, key = adAddressKey(trimmed(&in.URL), &errs)
	if link == nil {
		errs.Add("url", "is required")
	}
	return link, key, errs
}

// storeCapture saves one checked ad: a new lead (from LinkedIn for a LinkedIn
// job, else as saved by hand), or the lead saved already at its address with
// the details it lacked; then its text, and the audit entry (ids only). batch:
// one of the jobs picked from a companion job search.
func storeCapture(ctx context.Context, tx pgx.Tx, q *store.Queries, in CapturedAd, link, key *string, batch bool) (store.JobLead, bool, error) {
	origin := OriginManual
	if LinkedInJob(*key) != "" {
		origin = OriginLinkedIn
	}
	row, err := q.InsertLead(ctx, store.InsertLeadParams{
		CompanyName: in.CompanyName, Title: in.Title, Location: in.Location, Url: link, UrlKey: key, Origin: origin, PostedAt: in.PostedAt,
		CompanyPage: in.CompanyPage,
	})
	created := err == nil
	if database.IsNoRows(err) {
		saved, err := q.LeadByURLKey(ctx, key)
		if err != nil {
			return store.JobLead{}, false, err
		}
		if row, err = q.FillLead(ctx, store.FillLeadParams{ID: saved.ID, Location: in.Location, PostedAt: in.PostedAt, CompanyPage: in.CompanyPage}); err != nil {
			return store.JobLead{}, false, err
		}
	} else if err != nil {
		return store.JobLead{}, false, err
	}
	// A job search's summary never replaces an ad's text saved before (often the full ad); one ad's capture does.
	if err := saveAdText(ctx, q, row.ID, in.AdText, false, !batch); err != nil {
		return store.JobLead{}, false, err
	}
	changes := map[string]any{"created": created, "origin": row.Origin, "adText": in.AdText != nil}
	if batch {
		changes["batch"] = true
	}
	return row, created, audit.Record(ctx, tx, audit.Entry{Action: "job_lead.captured", EntityType: "job_lead", EntityID: row.ID, Changes: changes})
}
