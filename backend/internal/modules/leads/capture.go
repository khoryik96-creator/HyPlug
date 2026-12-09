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
	PostedAt                *time.Time
}

// Capture saves an ad the companion read. The ad's address names it: an ad
// saved already (by hand, from a source, or read before) keeps its lead and
// gets the text and details it lacked (created false); a new one is added,
// from LinkedIn for a LinkedIn job, else as saved by hand.
func (s *Service) Capture(ctx context.Context, p authz.Principal, in CapturedAd) (LeadView, bool, error) {
	var errs apperr.FieldErrors
	in.CompanyName, in.Title = strings.Join(strings.Fields(in.CompanyName), " "), strings.Join(strings.Fields(in.Title), " ")
	in.Location = trimmed(in.Location)
	if in.CompanyName == "" {
		errs.Add("companyName", "is required")
	}
	if in.Title == "" {
		errs.Add("title", "is required")
	}
	link, key := adAddressKey(trimmed(&in.URL), &errs)
	if link == nil {
		errs.Add("url", "is required")
	}
	if err := errs.Err(); err != nil {
		return LeadView{}, false, err
	}
	origin := OriginManual
	if LinkedInJob(*key) != "" {
		origin = OriginLinkedIn
	}
	var out LeadView
	created := false
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.InsertLead(ctx, store.InsertLeadParams{
			CompanyName: in.CompanyName, Title: in.Title, Location: in.Location, Url: link, UrlKey: key, Origin: origin, PostedAt: in.PostedAt,
		})
		switch {
		case database.IsNoRows(err):
			saved, err := q.LeadByURLKey(ctx, key)
			if err != nil {
				return err
			}
			if row, err = q.FillLead(ctx, store.FillLeadParams{ID: saved.ID, Location: in.Location, PostedAt: in.PostedAt}); err != nil {
				return err
			}
			if out, err = view(ctx, q, row.ID); err != nil {
				return err
			}
		case err != nil:
			return err
		default:
			created, out = true, LeadView{Lead: row}
		}
		if err := saveAdText(ctx, q, row.ID, in.AdText, false, true); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "job_lead.captured", EntityType: "job_lead", EntityID: row.ID,
			Changes: map[string]any{"created": created, "origin": row.Origin, "adText": in.AdText != nil}})
	})
	return out, created, err
}
