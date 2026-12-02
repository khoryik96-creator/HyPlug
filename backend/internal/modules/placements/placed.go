package placements

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Candidates is told when a placement is recorded (the candidates module,
// through internal/app): the candidate is shown as placed, at the salary
// agreed on the placement (nil: none given now; the salary offered, if any).
type Candidates interface {
	Placed(ctx context.Context, tx pgx.Tx, p authz.Principal, applicationID, candidateID string, agreed *Salary) error
}

// FollowPlacementsWith sets who is told of placements (called by internal/app).
func (m *Module) FollowPlacementsWith(c Candidates) { m.service.candidates = c }

func (s *Service) followed(ctx context.Context, tx pgx.Tx, p authz.Principal, appID, candidateID string, agreed *Salary) error {
	if s.candidates == nil {
		return nil
	}
	return s.candidates.Placed(ctx, tx, p, appID, candidateID, agreed)
}
