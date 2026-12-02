package candidates

// A placement recorded (placements module): the candidate is shown as
// placed, and their current salary becomes the one they were placed at.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Placed is told, in the transaction recording a placement, that the
// candidate was placed: their status becomes Placed (for those who may set
// it) and, given the salary they were placed at, their current salary
// becomes it (for those who may change salaries; their expected salary and
// salary notes stay). A salary that is not a valid current salary is left.
func (m *Module) Placed(ctx context.Context, tx pgx.Tx, p authz.Principal, id string, salary *SalaryAmount) error {
	q := store.New(tx)
	changes := map[string]any{}
	if p.Can(api.PermissionCandidatesStatusUpdate) {
		was, err := q.MarkCandidatePlaced(ctx, id)
		switch {
		case database.IsNoRows(err): // placed already
		case err != nil:
			return err
		default:
			changes["availability"] = map[string]any{"from": was, "to": "placed"}
		}
	}
	if salary != nil && p.Can(api.PermissionCandidatesCompensationUpdate) && ValidateCompensation(salary, nil).Err() == nil {
		changed, err := placedAt(ctx, tx, q, id, salary)
		if err != nil {
			return err
		}
		if changed {
			changes["currentSalary"] = audit.Redacted // never the amount
		}
	}
	if len(changes) == 0 {
		return nil
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "candidate.placed", EntityType: "candidate", EntityID: id, Changes: changes})
}

// placedAt makes salary the candidate's current salary (false: it was already).
func placedAt(ctx context.Context, tx pgx.Tx, q *store.Queries, id string, salary *SalaryAmount) (bool, error) {
	version := 0
	var expected *SalaryRange
	row, err := q.GetCompensation(ctx, id)
	switch {
	case database.IsNoRows(err):
	case err != nil:
		return false, err
	default:
		c, err := fromCompensationRow(row)
		if err != nil {
			return false, err
		}
		if c.Current != nil && c.Current.Amount == salary.Amount && c.Current.Currency == salary.Currency && c.Current.Period == salary.Period {
			return false, nil
		}
		version, expected = c.Version, c.Expected
	}
	_, err = setCompensationIn(ctx, tx, id, version, salary, expected, Change[*string]{})
	return err == nil, err
}
