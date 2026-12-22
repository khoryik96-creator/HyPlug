package app

// A search's people ranked for the role it names (1.254.3): the candidates
// module's search finds them, the matching module ranks them by the rule a
// job's possible candidates use.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type candidatesRoles struct{ matching *matching.Module }

func (candidatesRoles) RoleOf(role string, parts [][]string) string {
	if role != "" {
		return matching.CleanRole(role)
	}
	return matching.RoleIn(parts)
}

func (a candidatesRoles) Rank(ctx context.Context, tx pgx.Tx, p authz.Principal, role string, parts [][]string, people []candidates.RolePerson) ([]candidates.RoleFit, api.CandidateRankingMeaning, error) {
	in := make([]matching.RolePerson, len(people))
	for i, c := range people {
		in[i] = matching.RolePerson{ID: c.ID, Title: c.Title, Company: c.Company, UpdatedAt: c.UpdatedAt, InProfile: c.InProfile}
		for _, h := range c.Held {
			in[i].Held = append(in[i].Held, matching.HeldTitle{Title: h.Title, EndYear: h.EndYear})
		}
	}
	places, meaning, err := a.matching.RankForRole(ctx, tx, p, matching.NewRole(role, matching.OtherNames(role, parts)), in)
	out := make([]candidates.RoleFit, len(places))
	for i, pl := range places {
		out[i] = candidates.RoleFit{CandidateID: pl.ID, Fit: pl.Fit()}
	}
	return out, meaning, err
}

func (candidatesRoles) LowerForLevel(role, title, company string) (float64, string) {
	return matching.LowerForLevel(role, title, company)
}
