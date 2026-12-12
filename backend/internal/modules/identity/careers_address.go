package identity

// The careers page address (1.181.0): made from the company name at sign-up
// ("hiringplug-trial"), changed by an owner or admin. The addresses it had
// before keep working (tenant_former_slug), so links already shared land on
// the page at its new address; no other company may take one of them.

import (
	"context"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// formerAddressesKept is how many addresses a company had are kept working
// (and kept from other companies): the oldest beyond go (1.182.1).
const formerAddressesKept = 5

var (
	notSlug = regexp.MustCompile(`[^a-z0-9]+`)
	slugRe  = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
)

// CareersSlug tidies an address typed ("Hyppies Recruitment" -> hyppies-recruitment) and checks it.
func CareersSlug(raw string) (string, error) {
	slug := strings.Trim(notSlug.ReplaceAllString(strings.ToLower(strings.TrimSpace(raw)), "-"), "-")
	if n := len(slug); n < 3 || n > 60 || !slugRe.MatchString(slug) {
		return "", apperr.Validation(apperr.FieldErrors{{Field: "slug", Message: "3 to 60 letters, digits and hyphens, e.g. hyppies-recruitment"}})
	}
	return slug, nil
}

func addressTaken(slug string) error {
	return apperr.New(api.ErrorCodeCAREERSADDRESSTAKEN, "Another company's careers page has the address "+slug+" (or had it): choose another.").
		WithDetail("slug", slug)
}

// SetCareersAddress changes the company's careers page address; the one it had stays working.
func (m *Module) SetCareersAddress(ctx context.Context, p authz.Principal, raw string) (api.Tenant, error) {
	slug, err := CareersSlug(raw)
	if err != nil {
		return api.Tenant{}, err
	}
	var out api.Tenant
	err = database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		// Locked: a change at the same moment waits, then sees this one's address as the one it had.
		before, err := q.LockTenant(ctx)
		if err != nil {
			return err
		}
		out = api.Tenant{Id: before.ID, Name: before.Name, CareersSlug: before.CareersSlug}
		if before.CareersSlug == slug {
			return nil
		}
		if taken, err := q.CareersSlugTaken(ctx, slug); err != nil {
			return err
		} else if taken {
			return addressTaken(slug)
		}
		if err := q.DropFormerSlug(ctx, slug); err != nil { // one it had before, taken again
			return err
		}
		if err := q.KeepFormerSlug(ctx, before.CareersSlug); err != nil {
			return err
		}
		if err := q.TrimFormerSlugs(ctx, formerAddressesKept); err != nil { // never more than a few held from others
			return err
		}
		row, err := q.SetCareersSlug(ctx, &slug)
		if database.IsUniqueViolation(err, "tenant_careers_slug_key") {
			return addressTaken(slug) // taken at the same moment
		}
		if err != nil {
			return err
		}
		out = api.Tenant{Id: row.ID, Name: row.Name, CareersSlug: row.CareersSlug}
		return audit.Record(ctx, tx, audit.Entry{Action: "tenant.careers_address_changed", EntityType: "tenant", EntityID: row.ID,
			Changes: map[string]any{"careersSlug": map[string]any{"from": before.CareersSlug, "to": slug}}})
	})
	return out, err
}

// SetCareersAddress handles PUT /v1/agency/careers-address.
func (h *HTTP) SetCareersAddress(ctx context.Context, req api.SetCareersAddressRequestObject) (api.SetCareersAddressResponseObject, error) {
	t, err := h.m.SetCareersAddress(ctx, authz.MustFromContext(ctx), req.Body.Slug)
	if err != nil {
		return nil, err
	}
	return api.SetCareersAddress200JSONResponse(t), nil
}
