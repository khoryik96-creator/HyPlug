package candidates

// A new candidate's work status: one that no upload, import or application
// gives starts with the company's choice (Settings; none until it makes
// one). Candidates already in HyPlug keep theirs: a CV for someone already
// here (an import that merges into them) does not change their status.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
)

// insertNew adds a new candidate, owned by owner (nil for none), with the
// company's starting work status when the profile gives none.
func (s *Service) insertNew(ctx context.Context, tx pgx.Tx, profile Profile, owner *string) (store.Candidate, error) {
	if profile.Availability == nil && s.starting != nil {
		status, err := s.starting.NewCandidateAvailability(ctx, tx)
		if err != nil {
			return store.Candidate{}, err
		}
		if status != "" {
			profile.Availability = &status
		}
	}
	return store.New(tx).InsertCandidate(ctx, insertParams(profile, owner))
}
