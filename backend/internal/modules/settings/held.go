package settings

// Settings > System after a restore: the jobs it held because they act
// outside HyPlug (emails, calendar updates, webhooks, automations) or
// ask a paid AI, each released or cancelled, or all at once. Audited like a
// retried job. A company's owners and admins see and settle their own; the
// agency that runs the server (runsServer) every company's, so one restore
// never waits on a company nobody looks after (hp jobs does the same on the
// server). Other companies learn only that some of their jobs were held
// after a restore of the server, and how many: never the backup's name nor
// other companies' counts.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const heldShown = 200

// settle is how held jobs are settled.
type settle int

const (
	releaseHeld settle = iota
	skipHeld           // cancelled; a repeating one's next run is queued
	stopHeld           // cancelled; a repeating one's chain ends
	cancelAll          // every one cancelled: stopped after a restore from another server, skipped after one of this server's
)

// settleHeld releases (or cancels) one held job of the company, or all of
// them (jobID ""), and returns the new status.
func (s *Service) settleHeld(ctx context.Context, p authz.Principal, jobID string, how settle) (SystemStatus, error) {
	var out SystemStatus
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		action, all := "settings.job_cancelled", "settings.held_jobs_cancelled"
		if how == releaseHeld {
			action, all = "settings.job_released", "settings.held_jobs_released"
		}
		everyCompany, err := s.runsServer(ctx, tx, p)
		if err != nil {
			return err
		}
		scope := p.TenantID
		if everyCompany {
			scope = jobqueue.Everywhere
		}
		stop := how == stopHeld
		if how == cancelAll {
			if stop, err = jobqueue.StopsWhenAllCancelled(ctx, tx); err != nil {
				return err
			}
		}
		var n int
		if how == releaseHeld {
			n, err = jobqueue.Release(ctx, tx, scope, jobID)
		} else {
			n, err = jobqueue.CancelHeld(ctx, tx, scope, jobID, stop)
		}
		if err != nil {
			return err
		}
		if jobID != "" && n == 0 {
			return apperr.NotFound("held job")
		}
		entry := audit.Entry{Action: action, EntityType: "job", EntityID: jobID, Changes: map[string]any{}}
		if jobID == "" {
			entry = audit.Entry{Action: all, EntityType: "tenant", EntityID: p.TenantID, Changes: map[string]any{"jobs": n}}
		}
		if how != releaseHeld {
			entry.Changes["repeating"] = map[bool]string{true: "stopped", false: "skipped"}[stop]
		}
		if everyCompany {
			entry.Changes["everyCompany"] = true
		}
		if n > 0 {
			if err := audit.Record(ctx, tx, entry); err != nil {
				return err
			}
		}
		out, err = s.systemStatus(ctx, tx, p)
		return err
	})
	return out, err
}

// ReleaseHeldJob handles POST /v1/settings/system/jobs/{jobId}/release.
func (h *HTTP) ReleaseHeldJob(ctx context.Context, req api.ReleaseHeldJobRequestObject) (api.ReleaseHeldJobResponseObject, error) {
	st, err := h.svc.settleHeld(ctx, authz.MustFromContext(ctx), req.JobId, releaseHeld)
	if err != nil {
		return nil, err
	}
	return api.ReleaseHeldJob200JSONResponse(systemToAPI(st)), nil
}

// CancelHeldJob handles POST /v1/settings/system/jobs/{jobId}/cancel: a
// repeating job is skipped (its next run queued), or stopped with ?stop=true.
func (h *HTTP) CancelHeldJob(ctx context.Context, req api.CancelHeldJobRequestObject) (api.CancelHeldJobResponseObject, error) {
	how := skipHeld
	if req.Params.Stop != nil && *req.Params.Stop {
		how = stopHeld
	}
	st, err := h.svc.settleHeld(ctx, authz.MustFromContext(ctx), req.JobId, how)
	if err != nil {
		return nil, err
	}
	return api.CancelHeldJob200JSONResponse(systemToAPI(st)), nil
}

// SettleHeldJobs handles POST /v1/settings/system/held.
func (h *HTTP) SettleHeldJobs(ctx context.Context, req api.SettleHeldJobsRequestObject) (api.SettleHeldJobsResponseObject, error) {
	how := cancelAll
	if req.Body.Action == api.SettleHeldJobsJSONBodyActionRelease {
		how = releaseHeld
	}
	st, err := h.svc.settleHeld(ctx, authz.MustFromContext(ctx), "", how)
	if err != nil {
		return nil, err
	}
	return api.SettleHeldJobs200JSONResponse(systemToAPI(st)), nil
}

// heldStatus fills in the held jobs and the last restore as p may see them.
func (s *Service) heldStatus(ctx context.Context, tx pgx.Tx, p authz.Principal, out *SystemStatus) error {
	everyCompany, err := s.runsServer(ctx, tx, p)
	if err != nil {
		return err
	}
	scope := p.TenantID
	if everyCompany {
		scope = jobqueue.Everywhere
	}
	if out.Held, err = jobqueue.Held(ctx, tx, scope, heldShown); err != nil {
		return err
	}
	out.HeldEveryCompany = everyCompany
	restored, ok, err := jobqueue.LastRestore(ctx, tx)
	switch {
	case err != nil || !ok:
		return err
	case everyCompany:
		out.Restore = &restored
	case len(out.Held) > 0: // only that, and how many of theirs
		out.Restore = &jobqueue.Restored{RestoredAt: restored.RestoredAt, Held: len(out.Held)}
	}
	return nil
}

func heldToAPI(st SystemStatus, out *api.SystemStatus) {
	out.Held = []api.HeldJob{}
	for _, j := range st.Held {
		h := api.HeldJob{Id: j.ID, Kind: j.Kind, Recurring: jobqueue.IsRecurring(j.Kind), Attempts: j.Attempts, CreatedAt: j.CreatedAt,
			HeldAt: c.OrNull(j.HeldAt), RunAfter: j.RunAfter}
		h.Company.SetNull()
		if st.HeldEveryCompany {
			h.Company.Set(j.Company)
		}
		out.Held = append(out.Held, h)
	}
	out.HeldEveryCompany = st.HeldEveryCompany
	out.Restore.SetNull()
	if r := st.Restore; r != nil {
		info := api.RestoreInfo{EveryCompany: st.HeldEveryCompany, RestoredAt: r.RestoredAt, Held: r.Held}
		info.BackupName.SetNull()
		info.FromAnotherServer.SetNull()
		info.ReleasedAt.SetNull()
		if st.HeldEveryCompany {
			info.BackupName.Set(r.BackupName)
			info.FromAnotherServer.Set(r.FromAnotherServer())
			info.Resumed = r.Resumed
			info.ReleasedAt = c.OrNull(r.ReleasedAt)
		}
		out.Restore.Set(info)
	}
}
