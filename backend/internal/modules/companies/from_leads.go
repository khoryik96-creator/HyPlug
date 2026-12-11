package companies

// Companies added from Leads (1.172.0): Find HR's "Add to HyPlug" on a job
// lead marks the company it adds, so whoever added it is told in the bell.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
)

// FromLeads is a company a user added from Leads.
type FromLeads struct {
	ID, Name string
	At       time.Time
}

// AddedFromLeadsBy returns the companies the user added from Leads since
// then, newest first (at most 50), in the caller's transaction.
func (m *Module) AddedFromLeadsBy(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]FromLeads, error) {
	rows, err := store.New(tx).CompaniesFromLeadsSince(ctx, store.CompaniesFromLeadsSinceParams{UserID: userID, Since: since})
	if err != nil {
		return nil, err
	}
	out := make([]FromLeads, len(rows))
	for i, r := range rows {
		out[i] = FromLeads{ID: r.ID, Name: r.Name, At: r.CreatedAt}
	}
	return out, nil
}

// withOrigin adds where a company was added from to its audit entry.
func withOrigin(changes map[string]any, fromLeads bool) map[string]any {
	if fromLeads {
		changes["madeFrom"] = map[string]any{"from": nil, "to": "lead"}
	}
	return changes
}
