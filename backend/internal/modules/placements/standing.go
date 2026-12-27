package placements

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements/internal/store"
)

// Standing returns the placements that stand of these applications, and of
// these jobs those imported from JobAdder (they have no application), as the
// application or job each is of, in the caller's transaction: how many
// people each company of a list has had placed (1.287.0).
func (m *Module) Standing(ctx context.Context, tx pgx.Tx, applicationIDs, jobIDs []string) (applications, jobs []string, err error) {
	rows, err := store.New(tx).StandingPlacements(ctx, store.StandingPlacementsParams{ApplicationIds: applicationIDs, JobIds: jobIDs})
	for _, r := range rows {
		if r.ApplicationID != nil {
			applications = append(applications, *r.ApplicationID)
		} else if r.JobOrderID != nil {
			jobs = append(jobs, *r.JobOrderID)
		}
	}
	return applications, jobs, err
}
