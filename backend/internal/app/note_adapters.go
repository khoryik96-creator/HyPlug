package app

// The notes module tags teammates with @ (1.114.0): the identity module's
// active users, as the notes module needs them.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

type noteUsers struct{ *identity.Module }

func (u noteUsers) Teammates(ctx context.Context, tx pgx.Tx) ([]notes.Teammate, error) {
	members, err := u.ActiveMembers(ctx, tx)
	out := make([]notes.Teammate, len(members))
	for i, m := range members {
		out[i] = notes.Teammate{ID: m.ID, Name: m.Name}
	}
	return out, err
}
