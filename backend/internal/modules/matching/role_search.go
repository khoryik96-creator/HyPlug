package matching

// Ranking a search's people for its role, in the caller's transaction: by
// title, level and job function at once, then by meaning for those it is
// worth reading (1.254.7). The rule is role.go.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// rolesByMeaning is how many are compared by meaning for a role, one by one
// (the meaning module's own limit): the nearest by title when more are found.
const rolesByMeaning = 2000

// RankForRole orders people for a role, best first, those far from it last
// (RolePlace.Apart). While the role's words are read by meaning (a moment),
// or without a meaning model, the order is by title, level and job function.
func (m *Module) RankForRole(ctx context.Context, tx pgx.Tx, p authz.Principal, role Role, people []RolePerson) ([]RolePlace, api.CandidateRankingMeaning, error) {
	places := role.Place(people, m.service.now())
	OrderPlaces(places, nil)
	if m.service.deps.Meaning == nil {
		return places, api.CandidateRankingMeaningUnavailable, nil
	}
	var among []string
	for _, pl := range places {
		if !pl.Apart && len(among) < rolesByMeaning {
			among = append(among, pl.ID)
		}
	}
	if len(among) == 0 || len(role.jobs) == 0 {
		return places, api.CandidateRankingMeaningReady, nil // no one to put in a closer order
	}
	near := make(map[string]RoleMeaning, len(among))
	reading := false
	for i, job := range role.jobs {
		found, err := m.service.deps.Meaning.ForRole(ctx, tx, p, inFull(job.text), among)
		if err != nil {
			return nil, "", err
		}
		switch found.Outcome.Status {
		case api.MeaningOutcomeStatusReading: // the others are asked for too, to be read meanwhile
			reading = true
		case api.MeaningOutcomeStatusUnavailable:
			return places, api.CandidateRankingMeaningUnavailable, nil
		case api.MeaningOutcomeStatusReady:
			addNear(near, i, found)
		}
	}
	if reading {
		return places, api.CandidateRankingMeaningReading, nil
	}
	OrderPlaces(places, near)
	return places, api.CandidateRankingMeaningReady, nil
}

// addNear keeps how near meaning finds each to one of the jobs asked for,
// where that is nearer than to those before it.
func addNear(near map[string]RoleMeaning, job int, found MeaningFound) {
	for _, mt := range found.Matches {
		n := RoleMeaning{Score: mt.Score, Job: job}
		if mt.Why.Strength == api.MeaningWhyStrengthStrong && mt.Why.Title != nil && mt.Why.TitleWhen != nil && *mt.Why.TitleWhen == "now" {
			n.Now = *mt.Why.Title
		}
		if had, ok := near[mt.CandidateID]; !ok || n.Score > had.Score {
			near[mt.CandidateID] = n
		}
	}
}
