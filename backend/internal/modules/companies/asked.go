package companies

// What Bola is asked of a client (1.299.0): which companies a question
// names, whether their terms and benefits are saved, and the benefits
// themselves, for the assistant, in its transaction and as the user may see
// them (internal/app checks companies:read). A client's rates are shown by
// the web app, from the terms' own endpoint: nothing here reads them.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Asked is a company a question may mean.
type Asked struct {
	ID, Name string
	// Core is its name as compared: small letters, no accents, the legal
	// form ("Sdn Bhd") left out.
	Core string
}

// Saved is what is saved of a company: any terms of business, and any
// benefit or step before an offer.
type Saved struct{ Terms, Benefits bool }

// BegunIn returns the companies whose name begins with a word of text (at
// most limit), those named in full first.
func (m *Module) BegunIn(ctx context.Context, tx pgx.Tx, text string, limit int) ([]Asked, error) {
	rows, err := store.New(tx).CompaniesBegunIn(ctx, store.CompaniesBegunInParams{Said: text, MaxRows: int32(limit)}) //nolint:gosec // a small limit
	if err != nil {
		return nil, err
	}
	out := make([]Asked, len(rows))
	for i, r := range rows {
		out[i] = Asked(r)
	}
	return out, nil
}

// SpeltLike returns the companies spelt much like name, the closest first
// (at most limit): "Nothwind" is Northwind Trading.
func (m *Module) SpeltLike(ctx context.Context, tx pgx.Tx, name string, limit int) ([]Asked, error) {
	q := store.New(tx)
	if err := q.SetSpeltLikeThreshold(ctx); err != nil {
		return nil, err
	}
	rows, err := q.CompaniesSpeltLike(ctx, store.CompaniesSpeltLikeParams{Name: name, MaxRows: int32(limit)}) //nolint:gosec // a small limit
	if err != nil {
		return nil, err
	}
	out := make([]Asked, len(rows))
	for i, r := range rows {
		out[i] = Asked(r)
	}
	return out, nil
}

// AskedByID returns one company by its id; ok is false when there is none
// (removed, or in the Bin).
func (m *Module) AskedByID(ctx context.Context, tx pgx.Tx, companyID string) (a Asked, ok bool, err error) {
	row, err := store.New(tx).CompanyAsked(ctx, companyID)
	if database.IsNoRows(err) {
		return Asked{}, false, nil
	}
	return Asked(row), err == nil, err
}

// SavedOf says what is saved of each of these companies.
func (m *Module) SavedOf(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string]Saved, error) {
	if len(companyIDs) == 0 {
		return map[string]Saved{}, nil
	}
	rows, err := store.New(tx).CompaniesSaved(ctx, companyIDs)
	out := make(map[string]Saved, len(rows))
	for _, r := range rows {
		out[r.ID] = Saved{Terms: r.HasTerms, Benefits: r.HasBenefits}
	}
	return out, err
}

// Benefits returns a client's benefits and steps before an offer as last
// saved (Version 0: none yet).
func (m *Module) Benefits(ctx context.Context, tx pgx.Tx, companyID string) (Benefits, error) {
	return m.service.benefitsIn(ctx, tx, companyID)
}
