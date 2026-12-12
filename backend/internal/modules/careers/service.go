package careers

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ratelimit"
)

// Service holds the careers use cases.
type Service struct {
	pool      *pgxpool.Pool
	deps      Deps
	limiter   *ratelimit.Limiter
	publicURL string
}

// Feed returns the careers page's open ads as an XML job feed (its links at the page's address now).
func (s *Service) Feed(ctx context.Context, slug string) ([]byte, error) {
	page, err := s.Page(ctx, slug)
	if err != nil {
		return nil, err
	}
	return Feed(page.Name, page.Slug, s.publicURL, page.Ads, time.Now())
}

// LinkedInFeed returns the page's ads as LinkedIn's XML job feed (job wrapping).
func (s *Service) LinkedInFeed(ctx context.Context, slug string) ([]byte, error) {
	page, err := s.Page(ctx, slug)
	if err != nil {
		return nil, err
	}
	return LinkedInFeed(page.Name, page.Slug, s.publicURL, page.Ads, time.Now())
}

// tenant turns a page address (now or before) into the company's tenant scope,
// its name and its address now.
func (s *Service) tenant(ctx context.Context, slug string) (p authz.Principal, name, current string, err error) {
	tenantID, name, current, ok, err := s.deps.Tenants.CareersTenant(ctx, slug)
	if err != nil {
		return authz.Principal{}, "", "", err
	}
	if !ok {
		return authz.Principal{}, "", "", apperr.NotFound("careers page")
	}
	return authz.System(tenantID), name, current, nil
}

// Page is a careers page: the company's name, its address now and its published ads.
type Page struct {
	Name, Slug string
	Ads        []Ad
}

// Page returns the company's careers page, by an address it has now or had before.
func (s *Service) Page(ctx context.Context, slug string) (Page, error) {
	p, name, current, err := s.tenant(ctx, slug)
	if err != nil {
		return Page{}, err
	}
	out := Page{Name: name, Slug: current}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		out.Ads, err = s.deps.Ads.PublishedAds(ctx, tx)
		return err
	})
	return out, err
}

// Ad returns one published ad.
func (s *Service) Ad(ctx context.Context, slug, adID string) (Ad, error) {
	p, _, _, err := s.tenant(ctx, slug)
	if err != nil {
		return Ad{}, err
	}
	var ad Ad
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ad, err = s.deps.Ads.PublishedAd(ctx, tx, adID)
		return err
	})
	return ad, err
}

// Apply adds the applicant (or finds them by email), their CV and their
// application to the ad's job, in one transaction.
func (s *Service) Apply(ctx context.Context, slug, adID, clientAddr string, f Form, fileName string, cv []byte) error {
	if f.IsRobot() {
		logx.From(ctx).Info("careers form trap filled; ignored", "ad_id", adID)
		return nil
	}
	applicant, errs := f.Validate()
	if err := errs.Err(); err != nil {
		return err
	}
	if !s.limiter.Allow(clientAddr) {
		return apperr.New(api.ErrorCodeCAREERSTOOMANYAPPLICATIONS, "Too many applications from your connection. Please try again later.")
	}
	p, _, _, err := s.tenant(ctx, slug)
	if err != nil {
		return err
	}
	undo := func() {}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ad, err := s.deps.Ads.PublishedAd(ctx, tx, adID)
		if err != nil {
			return err
		}
		candidateID, created, err := s.deps.Candidates.FindOrCreateApplicant(ctx, tx, applicant)
		if err != nil {
			return err
		}
		documentID, removeFile, err := s.deps.CVs.AddFile(ctx, tx, p.TenantID, candidateID, fileName, cv)
		undo = removeFile
		if err != nil {
			return err
		}
		added, err := s.deps.Pipeline.AddApplied(ctx, tx, p.TenantID, ad.JobID, candidateID, applicant.Channel)
		if err != nil {
			return err
		}
		if err := s.deps.Consent.RecordFormConsent(ctx, tx, candidateID); err != nil {
			return err
		}
		// Counts and ids only: no names or contact details in the audit log.
		return audit.Record(ctx, tx, audit.Entry{
			Action: "careers.applied", EntityType: "candidate", EntityID: candidateID,
			Changes: map[string]any{
				"adId": adID, "jobId": ad.JobID, "documentId": documentID, "newCandidate": created,
				"addedToJob": added, "channel": applicant.Channel, "consent": true,
			},
		})
	})
	if err != nil {
		undo() // the transaction rolled back, so nothing refers to the stored CV
	}
	return err
}
