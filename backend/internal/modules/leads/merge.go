package leads

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
)

// MoveCompany links the leads and lead sources of company fromID to toID,
// inside the transaction merging two duplicate companies.
func (m *Module) MoveCompany(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	q := store.New(tx)
	if err := q.MoveCompanyLeads(ctx, store.MoveCompanyLeadsParams{FromID: &fromID, ToID: &toID}); err != nil {
		return err
	}
	if err := q.MoveCompanyLeadSources(ctx, store.MoveCompanyLeadSourcesParams{FromID: &fromID, ToID: &toID}); err != nil {
		return err
	}
	// Everyone's follows of the company merged away follow the one kept (1.170.2), once per person.
	if err := q.DropMergedFollows(ctx, store.DropMergedFollowsParams{FromID: fromID, ToID: toID}); err != nil {
		return err
	}
	return q.MoveCompanyFollows(ctx, store.MoveCompanyFollowsParams{FromID: fromID, ToID: toID})
}
