package candidates

// A LinkedIn profile imported as a new candidate (intake, 1.149.0): the
// candidate who already has it, across the company, so it is not added twice.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// WithLinkedin holds the LinkedIn profile at raw until the caller's
// transaction ends (so two imports of it at once cannot both find nobody),
// then returns the candidate who already has it, however its address is
// written and whoever may see them ("" when nobody does, or raw is no
// profile's address). Only the id: name them only to a user who may see them.
func (m *Module) WithLinkedin(ctx context.Context, tx pgx.Tx, raw string) (string, error) {
	url, key, ok := linkedin.Profile(raw)
	if !ok {
		return "", nil
	}
	q := store.New(tx)
	if err := q.LockCandidateLinkedin(ctx, key); err != nil {
		return "", err
	}
	id, err := q.CandidateWithLinkedin(ctx, url)
	if database.IsNoRows(err) {
		return "", nil
	}
	return id, err
}
