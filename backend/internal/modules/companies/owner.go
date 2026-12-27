package companies

// Who a company belongs to: the person who added it, until it is given to
// someone else. The owner filters lists; it never limits who sees a company.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ownerFor is who a company added by p belongs to: p, if p is a person (not
// an API key or the system).
func ownerFor(p authz.Principal) *string {
	if !strings.HasPrefix(p.UserID, "usr_") {
		return nil
	}
	id := p.UserID
	return &id
}

// ownerNames gives the names of these owners (those still known).
func (s *Service) ownerNames(ctx context.Context, tx pgx.Tx, owners []*string) (map[string]string, error) {
	var ids []string
	for _, o := range owners {
		if o != nil {
			ids = append(ids, *o)
		}
	}
	if len(ids) == 0 || s.users == nil {
		return map[string]string{}, nil
	}
	return s.users.UserNames(ctx, tx, ids)
}

// complete reads what a company's page shows besides its row: its
// industries, and its owner's name (nil without an owner, or for a user who
// is gone).
func (s *Service) complete(ctx context.Context, tx pgx.Tx, c *Company) error {
	if err := s.readIndustries(ctx, tx, c); err != nil {
		return err
	}
	names, err := s.ownerNames(ctx, tx, []*string{c.OwnerID})
	if err != nil || c.OwnerID == nil {
		return err
	}
	if n, ok := names[*c.OwnerID]; ok {
		c.OwnerName = &n
	}
	return nil
}

// SetOwner gives a company to an active user of the company, or to nobody.
// Whoever may edit the company may; who sees it does not change.
func (s *Service) SetOwner(ctx context.Context, p authz.Principal, id string, owner *string) (Company, error) {
	var out Company
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if s.industries != nil { // first, as every save does (no lock inversion)
			if err := s.industries.LockIn(ctx, tx); err != nil {
				return err
			}
		}
		q := store.New(tx)
		row, err := q.GetCompany(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("company")
		}
		if err != nil {
			return err
		}
		if owner != nil {
			active, err := s.users.ActiveUsers(ctx, tx, []string{*owner})
			if err != nil {
				return err
			}
			if _, ok := active[*owner]; !ok {
				var errs apperr.FieldErrors
				errs.Add("ownerId", "is not an active user of your company")
				return errs.Err()
			}
		}
		if before := row.OwnerID; !sameOwner(before, owner) { // nothing written when it stays the same
			if row, err = q.SetCompanyOwner(ctx, store.SetCompanyOwnerParams{ID: id, OwnerID: owner}); err != nil {
				return err
			}
			if err := audit.Record(ctx, tx, audit.Entry{
				Action: "company.owner_changed", EntityType: "company", EntityID: id,
				Changes: map[string]any{"ownerId": map[string]any{"from": before, "to": owner}},
			}); err != nil {
				return err
			}
		}
		out = fromRow(row)
		return s.complete(ctx, tx, &out)
	})
	return out, err
}

// SetCompanyOwner handles PUT /v1/companies/{companyId}/owner.
func (h *HTTP) SetCompanyOwner(ctx context.Context, req api.SetCompanyOwnerRequestObject) (api.SetCompanyOwnerResponseObject, error) {
	var owner *string
	if req.Body.OwnerId.IsSpecified() && !req.Body.OwnerId.IsNull() {
		id, _ := req.Body.OwnerId.Get()
		owner = &id
	}
	company, err := h.svc.SetOwner(ctx, authz.MustFromContext(ctx), req.CompanyId, owner)
	if err != nil {
		return nil, err
	}
	return api.SetCompanyOwner200JSONResponse(toAPI(company)), nil
}

func sameOwner(a, b *string) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }

// OwnerOf is who a company belongs to ("": nobody, or no such company), in
// the caller's transaction, for other modules.
func (m *Module) OwnerOf(ctx context.Context, tx pgx.Tx, companyID string) (string, error) {
	owner, err := store.New(tx).CompanyOwner(ctx, companyID)
	if database.IsNoRows(err) || (err == nil && owner == nil) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return *owner, nil
}

// OfNames is the companies of these names once their legal form is set aside
// ("Maju Foods" is "Maju Foods Sdn Bhd"), by the name asked for (those of no
// company are left out), in the caller's transaction, for other modules.
func (m *Module) OfNames(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error) {
	out := make(map[string]string, len(names))
	if len(names) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).CompaniesOfNames(ctx, names)
	for _, r := range rows {
		out[r.Asked] = r.ID
	}
	return out, err
}
