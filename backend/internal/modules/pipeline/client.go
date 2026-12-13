package pipeline

// The client's answer on a shortlist link moves the application: approved
// goes on to interview, rejected closes it (client rejected). An answer the
// client takes back within its 30 minutes puts it back where it was.

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ClientRejected is the reason an application is closed with when the client says no.
const ClientRejected = "client_rejected"

const viaShortlist = "client shortlist link"

// ClientApprovedStep is where an approved application goes: the job's first
// interview stage (nil with the standard stages), or ok false when the job
// has no interview stage.
func ClientApprovedStep(steps []Step, custom bool) (step *string, ok bool) {
	for _, st := range steps {
		if st.Stage == Interview {
			if !custom {
				return nil, true
			}
			key := st.Key
			return &key, true
		}
	}
	return nil, false
}

// ClientMove is what a client's answer did to an application: the stage it
// is at afterwards ("" when it is gone) and, when the answer moved it, the
// stage and the job's own stage (step) it was at before (From "" when it did
// not move), since when it had been there (FromSince), and its version once
// moved (any move made since changes it).
type ClientMove struct {
	Stage, From string
	FromStep    *string
	FromSince   *time.Time
	Version     int32
}

// ClientApproved moves an application the client approved to interview, in
// the caller's transaction, when it is at an earlier stage (applied,
// screening, submitted). An application that is gone returns Stage "" and no
// error.
func (m *Module) ClientApproved(ctx context.Context, tx pgx.Tx, id string) (ClientMove, error) {
	q := store.New(tx)
	row, err := q.GetApplication(ctx, id)
	if database.IsNoRows(err) {
		return ClientMove{}, nil
	}
	if err != nil {
		return ClientMove{}, err
	}
	if row.Stage != Applied && row.Stage != Screening && row.Stage != Submitted {
		return ClientMove{Stage: row.Stage}, nil
	}
	js, err := m.service.jobStages(ctx, tx, row.JobOrderID)
	if err != nil {
		return ClientMove{}, err
	}
	step, ok := ClientApprovedStep(js.Steps, js.Source != FromStandard)
	if !ok {
		return ClientMove{Stage: row.Stage}, nil
	}
	version, err := m.clientMove(ctx, tx, row, Interview, step, nil, nil, nil)
	return ClientMove{Stage: Interview, From: row.Stage, FromStep: row.Step, FromSince: &row.StageChangedAt, Version: version}, err
}

// ClientRejectedWith closes an application the client rejected, in the
// caller's transaction: rejected, reason client rejected, their comment as
// the note. A placed or closed application stays as it is. An application
// that is gone returns Stage "".
func (m *Module) ClientRejectedWith(ctx context.Context, tx pgx.Tx, id, comment string) (ClientMove, error) {
	q := store.New(tx)
	row, err := q.GetApplication(ctx, id)
	if database.IsNoRows(err) {
		return ClientMove{}, nil
	}
	if err != nil {
		return ClientMove{}, err
	}
	if row.Stage == Placed || IsClosed(row.Stage) {
		return ClientMove{Stage: row.Stage}, nil
	}
	reason := ClientRejected
	var note *string
	if c := strings.TrimSpace(comment); c != "" {
		if r := []rune(c); len(r) > 1000 {
			c = string(r[:1000])
		}
		note = &c
	}
	version, err := m.clientMove(ctx, tx, row, Rejected, nil, &reason, note, nil)
	return ClientMove{Stage: Rejected, From: row.Stage, FromStep: row.Step, FromSince: &row.StageChangedAt, Version: version}, err
}

// ClientAnswerTakenBack puts an application back where it was before a
// client's answer moved it (mv), in the caller's transaction, when the client
// takes the answer back: only while no one has moved it since (its version
// is the one the answer left; else still at the stage the answer put it), so
// a move someone made since is kept, even within that stage or back to it.
// Put back, it has been at that stage since it was before (FromSince), so
// one waiting there for days still shows as waiting. A job's own stage
// (step) no longer on the job becomes the first of its kind. It returns the
// stage the application is at afterwards ("" when it is gone).
func (m *Module) ClientAnswerTakenBack(ctx context.Context, tx pgx.Tx, id string, mv ClientMove) (string, error) {
	q := store.New(tx)
	row, err := q.GetApplication(ctx, id)
	if database.IsNoRows(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if mv.From == "" || row.Stage != mv.Stage || mv.From == mv.Stage || (mv.Version != 0 && row.Version != mv.Version) {
		return row.Stage, nil
	}
	step := mv.FromStep
	if step != nil {
		js, err := m.service.jobStages(ctx, tx, row.JobOrderID)
		if err != nil {
			return "", err
		}
		if step = StepStill(js.Steps, mv.From, *step); js.Source == FromStandard {
			step = nil // the standard stages have no steps
		}
	}
	_, err = m.clientMove(ctx, tx, row, mv.From, step, nil, nil, mv.FromSince)
	return mv.From, err
}

// StepStill is a job's own stage (step) of the given kind (stage): key when
// the job still has it, else the first of that kind, else nil.
func StepStill(steps []Step, stage, key string) *string {
	var first *string
	for _, st := range steps {
		if st.Stage != stage {
			continue
		}
		if st.Key == key {
			return &key
		}
		if first == nil {
			k := st.Key
			first = &k
		}
	}
	return first
}

// clientMove moves the application for the client's answer (since: when it
// entered that stage, nil now); it returns its version afterwards.
func (m *Module) clientMove(ctx context.Context, tx pgx.Tx, row store.Application, to string, step, reason, note *string, since *time.Time) (int32, error) {
	category, err := m.service.appCategory(ctx, tx, row.JobOrderID, to, step)
	if err != nil {
		return 0, err
	}
	moved, err := store.New(tx).MoveApplication(ctx, store.MoveApplicationParams{
		ID: row.ID, ExpectedVersion: row.Version, Stage: to, Step: step, Category: category, Reason: reason, ReasonNote: note, StageChangedAt: since,
	})
	if database.IsNoRows(err) {
		return 0, apperr.StaleVersion("application")
	}
	if err != nil {
		return 0, err
	}
	changes := map[string]any{"stage": map[string]string{"from": row.Stage, "to": moved.Stage}, "via": viaShortlist}
	if reason != nil {
		changes["reason"] = *reason
	}
	if note != nil {
		changes["reasonNote"] = *note
	}
	return moved.Version, audit.Record(ctx, tx, audit.Entry{Action: "application.moved", EntityType: "application", EntityID: row.ID, Changes: changes})
}
