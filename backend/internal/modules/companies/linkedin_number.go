package companies

// LinkedIn's number for a company (1.254.3): it never changes, so once the
// companion has read it from the company's LinkedIn page it is kept for the
// whole agency, and Find HR, Job leads and the contacts' LinkedIn checks
// start from it. It is kept by the page it was read from: a company has the
// number of the page it has now, never that of a page it had before.

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// LinkedinNumberDue is how long a kept number is used before the page is
// read again first.
const LinkedinNumberDue = 180 * 24 * time.Hour

var (
	linkedinNumberRe = regexp.MustCompile(`^[0-9]{1,24}$`)
	digitsRe         = regexp.MustCompile(`^[0-9]+$`)
)

// LinkedinNumber is LinkedIn's number for a company and where it is from.
type LinkedinNumber struct {
	Page   string // linkedinPageKey's
	Number string
	Name   *string // as LinkedIn showed it
	ReadAt time.Time
}

// Due says whether the page should be read again before using it.
func (n LinkedinNumber) Due(now time.Time) bool { return now.Sub(n.ReadAt) > LinkedinNumberDue }

// linkedinPageKey is a company's LinkedIn page in the one form it is
// compared and kept in ("" when it is not a company page).
func linkedinPageKey(raw string) string { return strings.ToLower(linkedin.CompanyPage(raw)) }

// checkLinkedinNumber says why number, read from page, cannot be the number
// of the company whose saved page is saved.
func checkLinkedinNumber(saved, page, number string) apperr.FieldErrors {
	var errs apperr.FieldErrors
	key := linkedinPageKey(page)
	if key == "" || key != linkedinPageKey(saved) {
		errs.Add("companyUrl", "is not the company's LinkedIn page now: reload and try again")
	}
	slug := strings.TrimSuffix(strings.TrimPrefix(key, "https://www.linkedin.com/company/"), "/")
	switch {
	case !linkedinNumberRe.MatchString(number):
		errs.Add("linkedinCompanyId", "LinkedIn's number for the company is needed")
	case digitsRe.MatchString(slug) && slug != number:
		errs.Add("linkedinCompanyId", "is not the number in the page's address")
	}
	return errs
}

// mayReadLinkedin allows whoever starts from the number: Find HR, the
// contacts' LinkedIn checks and Job leads.
func mayReadLinkedin(p authz.Principal) error {
	if p.Can(api.PermissionContactsCreate) || p.Can(api.PermissionContactsUpdate) || p.Can(api.PermissionLeadsManage) {
		return nil
	}
	return apperr.New(api.ErrorCodeFORBIDDEN, "Your role does not search LinkedIn from HyPlug (Settings › Roles and access).")
}

// LinkedinNumber returns the number read from the page the company has now
// (nil when none was).
func (s *Service) LinkedinNumber(ctx context.Context, p authz.Principal, companyID string) (*LinkedinNumber, error) {
	if err := mayReadLinkedin(p); err != nil {
		return nil, err
	}
	var out *LinkedinNumber
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		saved, err := savedLinkedinPage(ctx, q, companyID)
		if err != nil || linkedinPageKey(saved) == "" {
			return err
		}
		row, err := q.GetLinkedinNumber(ctx, linkedinPageKey(saved))
		if database.IsNoRows(err) {
			return nil
		}
		if err == nil {
			n := linkedinNumberFrom(row)
			out = &n
		}
		return err
	})
	return out, err
}

// KeepLinkedinNumber keeps the number the companion just read from the
// company's page. A first number, or one that differs from the one kept, is
// in the audit log; the same one again only counts as read now.
func (s *Service) KeepLinkedinNumber(ctx context.Context, p authz.Principal, companyID, page, number, name string) (LinkedinNumber, error) {
	var out LinkedinNumber
	if err := mayReadLinkedin(p); err != nil {
		return out, err
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		saved, err := savedLinkedinPage(ctx, q, companyID)
		if err != nil {
			return err
		}
		if err := checkLinkedinNumber(saved, page, number).Err(); err != nil {
			return err
		}
		key, shown := linkedinPageKey(saved), squeezedOrNil(&name)
		var before any
		row, err := q.InsertLinkedinNumber(ctx, store.InsertLinkedinNumberParams{Page: key, LinkedinCompanyID: number, LinkedinName: shown})
		if database.IsNoRows(err) { // one is kept already
			had, e := q.LockLinkedinNumber(ctx, key)
			if e != nil {
				return e
			}
			before = had.LinkedinCompanyID
			row, err = q.UpdateLinkedinNumber(ctx, store.UpdateLinkedinNumberParams{Page: key, LinkedinCompanyID: number, LinkedinName: shown})
		}
		if err != nil {
			return err
		}
		out = linkedinNumberFrom(row)
		if before == number {
			return nil
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "company.linkedin_number_kept", EntityType: "company", EntityID: companyID,
			Changes: map[string]any{"page": key, "linkedinCompanyId": map[string]any{"from": before, "to": number}}})
	})
	return out, err
}

func savedLinkedinPage(ctx context.Context, q *store.Queries, companyID string) (string, error) {
	saved, err := q.CompanyLinkedin(ctx, companyID)
	if database.IsNoRows(err) {
		return "", apperr.NotFound("company")
	}
	return saved, err
}

func linkedinNumberFrom(r store.CompanyLinkedinNumber) LinkedinNumber {
	return LinkedinNumber{Page: r.Page, Number: r.LinkedinCompanyID, Name: r.LinkedinName, ReadAt: r.ReadAt}
}
