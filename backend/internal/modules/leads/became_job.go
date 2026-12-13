package leads

// The job a lead became (1.188.0): Create job from this lead adds the job
// (jobs module, in its transaction), which links it here and marks the lead
// as became a client. The lead then shows its job, while it exists.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// JobLink is the job a lead became.
type JobLink struct {
	ID, Title string
}

// BecameJob links the lead to a job made from it and marks it as became a
// client, in the caller's transaction (the job's). A lead whose job still
// exists is refused with JOB_LEAD_HAS_JOB; no such lead is a validation
// error on jobLeadId.
func (m *Module) BecameJob(ctx context.Context, tx pgx.Tx, leadID, jobID string) error {
	q := store.New(tx)
	row, err := q.GetLeadForJob(ctx, leadID) // held: a job made from it at the same time waits, then finds this one
	if database.IsNoRows(err) {
		var errs apperr.FieldErrors
		errs.Add("jobLeadId", "no such lead")
		return errs.Err()
	}
	if err != nil {
		return err
	}
	if row.JobID != nil && *row.JobID != jobID {
		titles, err := m.service.jobTitles(ctx, tx, []string{*row.JobID})
		if err != nil {
			return err
		}
		if _, ok := titles[*row.JobID]; ok {
			return apperr.New(api.ErrorCodeJOBLEADHASJOB, "A job was made from this lead already.").WithDetail("jobId", *row.JobID)
		}
	}
	saved, err := q.SetLeadJob(ctx, store.SetLeadJobParams{ID: leadID, JobID: &jobID})
	if err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "job_lead.updated", EntityType: "job_lead", EntityID: leadID,
		Changes: audit.Diff(map[string]any{"status": row.Status, "jobId": row.JobID}, map[string]any{"status": saved.Status, "jobId": saved.JobID})})
}

// jobTitles names the jobs the caller can see (deleted ones are left out).
func (s *Service) jobTitles(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	if s.jobs == nil || len(ids) == 0 {
		return map[string]string{}, nil
	}
	return s.jobs.Titles(ctx, tx, ids)
}

// withJobs fills in the job each lead became, when it still exists.
func (s *Service) withJobs(ctx context.Context, tx pgx.Tx, views []*LeadView) error {
	var ids []string
	for _, v := range views {
		if v.Lead.JobID != nil {
			ids = append(ids, *v.Lead.JobID)
		}
	}
	titles, err := s.jobTitles(ctx, tx, ids)
	if err != nil {
		return err
	}
	for _, v := range views {
		if v.Lead.JobID == nil {
			continue
		}
		if title, ok := titles[*v.Lead.JobID]; ok {
			v.Job = &JobLink{ID: *v.Lead.JobID, Title: title}
		}
	}
	return nil
}
