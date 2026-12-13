package jobs

// A job made from a job lead (1.188.0: Create job from this lead): the lead
// is linked to the job and marked as became a client, in the job's
// transaction, through the leads module (adapted in internal/app).

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Leads is what this module needs from the leads module.
type Leads interface {
	// BecameJob links the lead to the job and marks it as became a client
	// (a validation error on jobLeadId when there is no such lead).
	BecameJob(ctx context.Context, tx pgx.Tx, leadID, jobID string) error
}

// Origin is where a new job's details came from (each "" for none): the job
// description its form was filled in from (kept with the job), and the job
// lead it was made from.
type Origin struct {
	JDFileID, LeadID string
}

// LinkLeadsWith gives the module the leads module, once both exist.
func (m *Module) LinkLeadsWith(l Leads) { m.service.leads = l }

// fromLead links a new job to the lead it was made from. That changes the
// lead too, so it needs leads:manage as well as jobs:create.
func (s *Service) fromLead(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID, jobID string) error {
	if !p.Can(api.PermissionLeadsManage) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "Making a job from a lead changes the lead, which you may not do.")
	}
	if s.leads == nil {
		return errors.New("jobs: a job lead was given, and no leads module is linked")
	}
	return s.leads.BecameJob(ctx, tx, leadID, jobID)
}
