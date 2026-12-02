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
// it), and for those who may change salaries their expected salary goes (they
// are no longer looking) and, given the salary they were placed at, their
// current salary becomes it (a salary that is not a valid current salary is
// left). Salary notes stay; a later screening call sets both again.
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
	if p.Can(api.PermissionCandidatesCompensationUpdate) {
		if salary != nil && ValidateCompensation(salary, nil).Err() != nil {
			salary = nil
		}
		changed, err := placedAt(ctx, tx, q, id, salary)
		if err != nil {
			return err
		}
		if changed {
			changes["compensation"] = audit.Redacted // never the amounts
		}
	}
	if len(changes) == 0 {
		return nil
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "candidate.placed", EntityType: "candidate", EntityID: id, Changes: changes})
}

// placedAt makes salary (nil: theirs stays) the candidate's current salary
// and takes their expected salary away (false: nothing to change).
func placedAt(ctx context.Context, tx pgx.Tx, q *store.Queries, id string, salary *SalaryAmount) (bool, error) {
	row, err := q.GetCompensation(ctx, id)
	if database.IsNoRows(err) {
		if salary == nil {
			return false, nil // nothing recorded, nothing placed at
		}
		_, err = setCompensationIn(ctx, tx, id, 0, salary, nil, Change[*string]{})
		return err == nil, err
	}
	if err != nil {
		return false, err
	}
	c, err := fromCompensationRow(row)
	if err != nil {
		return false, err
	}
	current := c.Current
	if salary != nil {
		current = salary
	}
	same := c.Current != nil && current != nil && *c.Current == *current || c.Current == nil && current == nil
	if same && c.Expected == nil {
		return false, nil
	}
	_, err = setCompensationIn(ctx, tx, id, c.Version, current, nil, Change[*string]{})
	return err == nil, err
}
