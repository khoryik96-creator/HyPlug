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

// Placed is one of someone's placements: of an application here, or, with
// none, one imported from JobAdder with its own job title and client.
type Placed struct {
	ID                                   string
	ApplicationID, JobTitle, CompanyName *string
}

// OfPerson returns someone's placements, in the caller's transaction: of
// their applications, and those JobAdder had of the archive people they were
// brought in from.
func (m *Module) OfPerson(ctx context.Context, tx pgx.Tx, applicationIDs, archivePeople []string) ([]Placed, error) {
	rows, err := store.New(tx).PlacementsOfPerson(ctx, store.PlacementsOfPersonParams{ApplicationIds: applicationIDs, ArchivePeople: archivePeople})
	out := make([]Placed, len(rows))
	for i, r := range rows {
		out[i] = Placed{ID: r.ID, ApplicationID: r.ApplicationID, JobTitle: r.JobTitle, CompanyName: r.CompanyName}
	}
	return out, err
}

// Exists reports whether a placement is there for the user (row-level
// security: whose candidates they see), in the caller's transaction.
func (m *Module) Exists(ctx context.Context, tx pgx.Tx, placementID string) (bool, error) {
	return store.New(tx).PlacementExists(ctx, placementID)
}
