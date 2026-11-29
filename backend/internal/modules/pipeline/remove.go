package pipeline

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Forget is told, in the transaction deleting them, which applications go:
// another module forgets or removes what it keeps about them (emails stay
// with the candidate, a fit score goes).
type Forget func(ctx context.Context, tx pgx.Tx, applicationIDs []string) error

// RefuseRemovalWith registers what else keeps an application from being
// taken off its job (a booking link still to be used), besides the records
// KeepRecordsWith checks.
func (m *Module) RefuseRemovalWith(checks ...Attached) { m.service.blockers = checks }

// ForgetWith registers the modules that keep references to applications:
// told before any application is deleted.
func (m *Module) ForgetWith(fns ...Forget) { m.service.forget = fns }

// deleteApplications deletes applications after the other modules forgot them.
func (s *Service) deleteApplications(ctx context.Context, tx pgx.Tx, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	for _, f := range s.forget {
		if err := f(ctx, tx, ids); err != nil {
			return err
		}
	}
	_, err := store.New(tx).DeleteApplications(ctx, ids)
	return err
}

// Remove takes a candidate off a job they were put on by mistake: the
// application and its stage history go, never one carrying an interview, an
// offer, a placement, a client link or a booking link still to be used
// (those are withdrawn instead). The application is held first, so an
// interview, an offer or a placement added meanwhile is either seen or
// waits until it is gone (never deleted with it). expectedVersion must be
// the version the user loaded.
func (s *Service) Remove(ctx context.Context, p authz.Principal, id string, expectedVersion int) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.LockApplication(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("application")
		}
		if err != nil {
			return err
		}
		if int(row.Version) != expectedVersion {
			return apperr.StaleVersion("application").WithDetail("currentVersion", row.Version)
		}
		for _, check := range append(append([]Attached{}, s.attached...), s.blockers...) {
			has, err := check(ctx, tx, []string{id})
			if err != nil {
				return err
			}
			if has[id] {
				return apperr.New(api.ErrorCodeAPPLICATIONNOTREMOVABLE,
					"This application has an interview, an offer, a placement, a client link or a booking link still to be used: move it to Withdrawn instead.")
			}
		}
		if err := s.deleteApplications(ctx, tx, []string{id}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{
			Action: "application.removed", EntityType: "application", EntityID: id,
			Changes: map[string]any{"jobId": row.JobOrderID, "candidateId": row.CandidateID, "stage": row.Stage},
		})
	})
}

// RemoveApplication handles DELETE /v1/applications/{applicationId}.
func (h *HTTP) RemoveApplication(ctx context.Context, req api.RemoveApplicationRequestObject) (api.RemoveApplicationResponseObject, error) {
	if err := h.svc.Remove(ctx, authz.MustFromContext(ctx), req.ApplicationId, req.Params.Version); err != nil {
		return nil, err
	}
	return api.RemoveApplication204Response{}, nil
}
