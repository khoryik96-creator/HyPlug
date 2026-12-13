package leads

// Deleting a job lead (1.181.0): whoever saved it may; a lead another person
// saved, or one a source or the morning search brought in (saved by the
// system), only someone who may delete any (owners and admins). The same
// job's open ads on other sites (its copies, listed with it) go too when the
// caller may delete them (1.182.1), and every deleted lead leaves its folders.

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

// FolderForget takes records deleted for good out of every folder (the folders module).
type FolderForget interface {
	ForgetItems(ctx context.Context, tx pgx.Tx, ids []string) error
}

// ForgetInFoldersWith sets who takes deleted leads out of folders (internal/app).
func (m *Module) ForgetInFoldersWith(f FolderForget) { m.service.folderForget = f }

// MayDeleteLead says whether someone may delete a lead: theirs, or any with leads.any:delete.
func MayDeleteLead(p authz.Principal, savedBy string) bool {
	return savedBy == p.UserID || p.Can(api.PermissionLeadsAnyDelete)
}

// LeadDeleted is what a delete did: leads deleted, and the job's copies the
// caller may not delete (another person's, or a source's), which stay.
type LeadDeleted struct{ Deleted, Kept int }

// DeleteLead deletes a job lead for good, with its open copies the caller may delete.
func (s *Service) DeleteLead(ctx context.Context, p authz.Principal, id string) (LeadDeleted, error) {
	var out LeadDeleted
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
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
		ids := []string{id}
		if row.JobKey != nil && row.ClosedAt == nil {
			copies, err := q.OpenLeadCopies(ctx, store.OpenLeadCopiesParams{JobKey: row.JobKey, ID: id})
			if err != nil {
				return err
			}
			for _, c := range copies {
				if MayDeleteLead(p, c.CreatedBy) {
					ids = append(ids, c.ID)
				} else {
					out.Kept++
				}
			}
		}
		for i, lead := range ids {
			n, err := q.DeleteLead(ctx, lead)
			if err != nil {
				return err
			}
			if n == 0 {
				if i == 0 {
					return apperr.NotFound("lead") // deleted meanwhile by someone else
				}
				continue
			}
			out.Deleted++
			changes := map[string]any{"companyName": row.CompanyName, "title": row.Title, "origin": row.Origin, "savedBy": row.CreatedBy}
			if i > 0 {
				changes = map[string]any{"copyOf": id}
			}
			if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.deleted", EntityType: "job_lead", EntityID: lead, Changes: changes}); err != nil {
				return err
			}
		}
		if s.folderForget != nil {
			return s.folderForget.ForgetItems(ctx, tx, ids)
		}
		return nil
	})
	return out, err
}
