package candidates

// What candidates do now, for telling who is worth a call again for a job
// (matching, 1.278.0): read in one go for many of them.

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
)

// Now is what a candidate does now.
type Now struct {
	Availability string // looking, passive, not_looking or placed ("": not set)
	Employer     string // the current company on their profile ("": none)
	RoleCompany  string // their newest role still going, in their work history: where ("": not said, or none)
	RoleSince    string // ... and when it began: 2021 or 2021-03 ("": not said, or none)
	AddedAt      time.Time
	Emails       []string // their addresses, lower case
	OwnerID      string   // the recruiter they belong to ("": nobody)
}

// NowOf returns what some candidates the user may see do now, in the
// caller's transaction (missing ones are left out).
func (m *Module) NowOf(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Now, error) {
	rows, err := store.New(tx).CandidatesNow(ctx, ids)
	out := make(map[string]Now, len(rows))
	for _, r := range rows {
		n := Now{Availability: value(r.Availability), Employer: value(r.CurrentCompany), RoleCompany: value(r.RoleCompany),
			RoleSince: value(r.RoleSince), AddedAt: r.CreatedAt, OwnerID: value(r.OwnerID)}
		for _, e := range []string{value(r.Email), value(r.AltEmail)} {
			if e != "" {
				n.Emails = append(n.Emails, strings.ToLower(e))
			}
		}
		out[r.ID] = n
	}
	return out, err
}

func value(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}
