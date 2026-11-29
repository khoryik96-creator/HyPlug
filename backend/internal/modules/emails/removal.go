package emails

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
)

// ForgetApplications is told, in the transaction taking them off their job,
// which applications go: their emails stay with the candidate, seen by
// whoever sees the candidate (an email of an application that no longer
// exists would be hidden from everyone who sees only some candidates).
func (m *Module) ForgetApplications(ctx context.Context, tx pgx.Tx, ids []string) error {
	q := store.New(tx)
	if err := q.ForgetEmailCandidateApplications(ctx, ids); err != nil {
		return err
	}
	return q.ForgetEmailApplications(ctx, ids)
}
