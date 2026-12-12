package leads

// Deleting a job lead (1.181.0): whoever saved it may; a lead another person
// saved, or one a source or the morning search brought in (saved by the
// system), only someone who may delete any (owners and admins).

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// MayDeleteLead says whether someone may delete a lead: theirs, or any with leads.any:delete.
func MayDeleteLead(p authz.Principal, savedBy string) bool {
	return savedBy == p.UserID || p.Can(api.PermissionLeadsAnyDelete)
}

// DeleteLead deletes a job lead for good.
func (s *Service) DeleteLead(ctx context.Context, p authz.Principal, id string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetLead(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("lead")
		}
		if err != nil {
			return err
		}
		if !MayDeleteLead(p, row.CreatedBy) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Only whoever saved this lead, or an owner or admin, can delete it.")
		}
		if _, err := q.DeleteLead(ctx, id); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "job_lead.deleted", EntityType: "job_lead", EntityID: id,
			Changes: map[string]any{"companyName": row.CompanyName, "title": row.Title, "origin": row.Origin, "savedBy": row.CreatedBy}})
	})
}
