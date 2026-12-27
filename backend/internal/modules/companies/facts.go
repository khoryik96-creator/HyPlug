package companies

// What the lists say beside a company (1.287.0): its open jobs, the people
// placed there, the job ads it has out and its fee, for many at once.

import (
	"context"
	"encoding/json"
	"math/big"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// titlesShown is how many open jobs are named beside a company.
const titlesShown = 2

// Dealings is what other modules know of companies (internal/app): each is
// read in the caller's transaction, and leaves out a company with none.
type Dealings interface {
	// OpenJobs returns the titles of their jobs open or on hold, the last changed first.
	OpenJobs(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string][]string, error)
	// Placed returns how many placements there stand.
	Placed(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string]int, error)
	// AdsOut returns how many jobs they advertise now, by their names.
	AdsOut(ctx context.Context, tx pgx.Tx, names map[string]string) (map[string]int, error)
}

// UseDealings tells the module where to read what other modules know.
func (m *Module) UseDealings(d Dealings) { m.service.dealings = d }

// Facts is what the lists say beside one company; nil is what the user may
// not read (or no terms).
type Facts struct {
	ID         string
	OpenJobs   *int
	JobTitles  []string // of the first open jobs
	Placed     *int
	AdsOut     *int
	LowestFee  *string // percentages of a year's salary, by its terms
	HighestFee *string
}

// Facts returns what the lists say beside each of these companies.
func (s *Service) Facts(ctx context.Context, p authz.Principal, ids []string) ([]Facts, error) {
	var out []Facts
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).CompanyFactsRows(ctx, ids)
		if err != nil {
			return err
		}
		seen, names := make([]string, len(rows)), make(map[string]string, len(rows))
		for i, r := range rows {
			seen[i], names[r.ID] = r.ID, r.Name
		}
		var jobs map[string][]string
		var placed, ads map[string]int
		if p.Can(api.PermissionJobsRead) {
			if jobs, err = s.dealings.OpenJobs(ctx, tx, seen); err != nil {
				return err
			}
		}
		if p.Can(api.PermissionPlacementsRead) {
			if placed, err = s.dealings.Placed(ctx, tx, seen); err != nil {
				return err
			}
		}
		if p.Can(api.PermissionLeadsRead) {
			if ads, err = s.dealings.AdsOut(ctx, tx, names); err != nil {
				return err
			}
		}
		out = make([]Facts, len(rows))
		for i, r := range rows {
			f := Facts{ID: r.ID}
			if jobs != nil {
				n := len(jobs[r.ID])
				f.OpenJobs, f.JobTitles = &n, jobs[r.ID][:min(n, titlesShown)]
			}
			f.Placed, f.AdsOut = countOf(placed, r.ID), countOf(ads, r.ID)
			if f.LowestFee, f.HighestFee, err = feesOf(r.Tiers); err != nil {
				return err
			}
			out[i] = f
		}
		return nil
	})
	return out, err
}

// countOf is a company's number, 0 when it has none, nil when it was not read.
func countOf(counts map[string]int, id string) *int {
	if counts == nil {
		return nil
	}
	n := counts[id]
	return &n
}

// feesOf returns the lowest and highest fee of a client's saved terms (nil
// without one).
func feesOf(tiers []byte) (lowest, highest *string, err error) {
	if len(tiers) == 0 {
		return nil, nil, nil
	}
	var list []Tier
	if err := json.Unmarshal(tiers, &list); err != nil {
		return nil, nil, err
	}
	var low, high *big.Rat
	for _, t := range list {
		fee := ratOf(t.FeePercent)
		if fee == nil {
			continue
		}
		if low == nil || fee.Cmp(low) < 0 {
			low, lowest = fee, trimZeros(t.FeePercent)
		}
		if high == nil || fee.Cmp(high) > 0 {
			high, highest = fee, trimZeros(t.FeePercent)
		}
	}
	return lowest, highest, nil
}

// CompanyFacts handles POST /v1/companies/facts.
func (h *HTTP) CompanyFacts(ctx context.Context, req api.CompanyFactsRequestObject) (api.CompanyFactsResponseObject, error) {
	got, err := h.svc.Facts(ctx, authz.MustFromContext(ctx), req.Body.Ids)
	if err != nil {
		return nil, err
	}
	out := api.CompanyFactsList{Items: make([]api.CompanyFacts, len(got))}
	for i, f := range got {
		item := api.CompanyFacts{Id: f.ID, Placed: nullOf(f.Placed), JobAds: nullOf(f.AdsOut)}
		item.OpenJobs.SetNull()
		item.Fee.SetNull()
		if f.OpenJobs != nil {
			item.OpenJobs = nullable.NewNullableWithValue(struct {
				Count  int      `json:"count"`
				Titles []string `json:"titles"`
			}{*f.OpenJobs, append([]string{}, f.JobTitles...)})
		}
		if f.LowestFee != nil && f.HighestFee != nil {
			item.Fee = nullable.NewNullableWithValue(struct {
				Highest api.DecimalAmount `json:"highest"`
				Lowest  api.DecimalAmount `json:"lowest"`
			}{*f.HighestFee, *f.LowestFee})
		}
		out.Items[i] = item
	}
	return api.CompanyFacts200JSONResponse(out), nil
}
