package auditlog

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
)

// RecentLimit is the most entries Recent returns.
const RecentLimit = 1000

// Named is an audit entry with who did it named, and the person it is
// about when it is about a user.
type Named struct {
	audit.Logged
	Actor   string
	Subject string
}

// Recent returns the company's entries with these actions since then,
// newest first (at most RecentLimit), named, in the caller's transaction (the
// security notices: notifications).
func (m *Module) Recent(ctx context.Context, tx pgx.Tx, actions []string, since time.Time) ([]Named, error) {
	logged, _, err := audit.Page(ctx, tx, audit.Filter{Actions: actions, From: &since}, nil, RecentLimit)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, 2*len(logged))
	for _, l := range logged {
		ids = append(ids, l.ActorID)
		if l.EntityType == "user" {
			ids = append(ids, l.EntityID)
		}
	}
	users, keys, err := m.service.actorNames(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]Named, len(logged))
	for i, l := range logged {
		out[i] = Named{Logged: l, Actor: ActorName(l.ActorID, users, keys)}
		if l.EntityType == "user" {
			out[i].Subject = users[l.EntityID]
		}
	}
	return out, nil
}
