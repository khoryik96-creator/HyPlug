package leads

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
)

// AdsOut returns how many jobs each of these companies (names by id)
// advertises now, by the leads linked to it or under its name; those with
// none are left out. In the caller's transaction (the companies' list, 1.286.0).
func (m *Module) AdsOut(ctx context.Context, tx pgx.Tx, companies map[string]string) (map[string]int, error) {
	ids, names := make([]string, 0, len(companies)), make([]string, 0, len(companies))
	for id, name := range companies {
		ids, names = append(ids, id), append(names, name)
	}
	rows, err := store.New(tx).OpenAdsOfCompanies(ctx, store.OpenAdsOfCompaniesParams{CompanyIds: ids, Names: names})
	out := make(map[string]int, len(rows))
	for _, r := range rows {
		out[r.CompanyID] = int(r.Ads)
	}
	return out, err
}
