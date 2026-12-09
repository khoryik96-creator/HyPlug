package leads

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// MaxCaptureBatch is how many picked jobs one save takes (the contract's maxItems).
const MaxCaptureBatch = 100

// Why a job was in Leads already.
const (
	KnownByURL          = "url"           // the same ad (its address)
	KnownByCompanyTitle = "company_title" // another ad with the same company and title
)

// Captured is what became of one picked job: its lead, whether it is new,
// and if not, why it was in Leads already.
type Captured struct {
	LeadID  string
	Created bool
	Already string // "", KnownByURL or KnownByCompanyTitle
}

// KnownQuery is one job a companion job search read, to look up in Leads.
type KnownQuery struct{ URL, CompanyName, Title string }

// Known is a job's lead in Leads, if any ("" when it is not there).
type Known struct{ LeadID, By string }

// companyTitleKey is a company and a title as LeadsByCompanyTitles compares
// them: lower case, runs of spaces as one, joined by a unit separator.
func companyTitleKey(company, title string) string {
	norm := func(s string) string { return strings.ToLower(strings.Join(strings.Fields(s), " ")) }
	return norm(company) + "\x1f" + norm(title)
}

// CaptureMany saves the jobs a recruiter picked from a companion job search,
// in one transaction, each as Capture saves one, except that a job whose
// company and title are a lead's already is not added again. Nothing is
// checked into a lead that was not picked.
func (s *Service) CaptureMany(ctx context.Context, p authz.Principal, ads []CapturedAd) ([]Captured, error) {
	if len(ads) == 0 || len(ads) > MaxCaptureBatch {
		return nil, apperr.Validation(apperr.FieldErrors{{Field: "items", Message: fmt.Sprintf("must hold 1 to %d jobs", MaxCaptureBatch)}})
	}
	links, keys := make([]*string, len(ads)), make([]*string, len(ads))
	var errs apperr.FieldErrors
	for i := range ads {
		var itemErrs apperr.FieldErrors
		links[i], keys[i], itemErrs = checkCapture(&ads[i])
		for _, e := range itemErrs {
			errs.Add(fmt.Sprintf("items.%d.%s", i, e.Field), e.Message)
		}
	}
	if err := errs.Err(); err != nil {
		return nil, err
	}
	out := make([]Captured, len(ads))
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		named, err := leadsByCompanyTitle(ctx, q, ads) // looked up once for the whole save
		if err != nil {
			return err
		}
		seen := map[string]int{} // an ad picked twice in one save is saved once
		for i, ad := range ads {
			if first, ok := seen[*keys[i]]; ok {
				out[i] = Captured{LeadID: out[first].LeadID, Already: KnownByURL}
				continue
			}
			seen[*keys[i]] = i
			title := companyTitleKey(ad.CompanyName, ad.Title)
			if _, err := q.LeadByURLKey(ctx, keys[i]); err == nil {
				out[i].Already = KnownByURL
			} else if !database.IsNoRows(err) {
				return err
			} else if id := named[title]; id != "" { // another ad of the same job (saved, or picked earlier in this save): not added again
				out[i] = Captured{LeadID: id, Already: KnownByCompanyTitle}
				continue
			}
			row, created, err := storeCapture(ctx, tx, q, ad, links[i], keys[i], true)
			if err != nil {
				return err
			}
			out[i].LeadID, out[i].Created = row.ID, created
			if _, ok := named[title]; !ok && created {
				named[title] = row.ID
			}
		}
		return nil
	})
	return out, err
}

// leadsByCompanyTitle is the leads saved already for these ads' companies
// and titles, by companyTitleKey.
func leadsByCompanyTitle(ctx context.Context, q *store.Queries, ads []CapturedAd) (map[string]string, error) {
	titles := make([]string, len(ads))
	for i, ad := range ads {
		titles[i] = companyTitleKey(ad.CompanyName, ad.Title)
	}
	rows, err := q.LeadsByCompanyTitles(ctx, titles)
	if err != nil {
		return nil, err
	}
	named := make(map[string]string, len(rows))
	for _, r := range rows {
		named[r.Key] = r.ID
	}
	return named, nil
}

// Known says which of these jobs are in Leads already: the same ad (its
// address), or failing that another ad with the same company and title.
func (s *Service) Known(ctx context.Context, p authz.Principal, jobs []KnownQuery) ([]Known, error) {
	keys, titles := make([]string, 0, len(jobs)), make([]string, 0, len(jobs))
	urlKeys := make([]string, len(jobs))
	for i, j := range jobs {
		urlKeys[i] = URLKey(strings.TrimSpace(j.URL))
		if urlKeys[i] != "" {
			keys = append(keys, urlKeys[i])
		}
		titles = append(titles, companyTitleKey(j.CompanyName, j.Title))
	}
	out := make([]Known, len(jobs))
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		byURL, err := q.LeadsByURLKeys(ctx, keys)
		if err != nil {
			return err
		}
		byTitle, err := q.LeadsByCompanyTitles(ctx, titles)
		if err != nil {
			return err
		}
		urls, named := map[string]string{}, map[string]string{}
		for _, r := range byURL {
			urls[r.UrlKey] = r.ID
		}
		for _, r := range byTitle {
			named[r.Key] = r.ID
		}
		for i, j := range jobs {
			if id := urls[urlKeys[i]]; urlKeys[i] != "" && id != "" {
				out[i] = Known{LeadID: id, By: KnownByURL}
			} else if id := named[companyTitleKey(j.CompanyName, j.Title)]; id != "" && strings.TrimSpace(j.CompanyName) != "" && strings.TrimSpace(j.Title) != "" {
				out[i] = Known{LeadID: id, By: KnownByCompanyTitle}
			}
		}
		return nil
	})
	return out, err
}
