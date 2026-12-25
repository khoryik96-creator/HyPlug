package jobadder

// A waiting record opened (1.254.0): its every field as JobAdder sent it
// (pay and fees left out), and the form of what Make live writes of it,
// each with what JobAdder sent (00348).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// WaitingDetail is a waiting (or left out) record, opened.
type WaitingDetail struct {
	Waiting
	Fields   []Field        // every value JobAdder sent
	Form     []WaitingField // what Make live writes, in the form's order
	Version  int            // to save an edit with
	EditedBy *string        // their name (nil: never edited, or by no one known)
	EditedAt *time.Time
}

// WaitingRecord is one record of the Waiting list and its every field (pay
// and fees left out).
func (s *Service) WaitingRecord(ctx context.Context, p authz.Principal, id string) (WaitingDetail, error) {
	var w WaitingDetail
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		r, err := q.GetJobadderWaiting(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("JobAdder record waiting")
		}
		if err != nil {
			return err
		}
		items := []Waiting{waitingOf(r.Entity, scored{bucket: r.Bucket, score: r.Score, reasons: r.Reasons, lastActive: r.LastActive,
			jobs: r.Jobs, placements: r.Placements, leftOut: r.LeftOut, edited: r.Edits != nil, setBy: r.SetAsideBy, setAt: r.SetAsideAt,
			id: r.ID, jobadderID: r.JobadderID, record: r.Record})}
		if err := s.lookAround(ctx, tx, q, items); err != nil {
			return err
		}
		w = WaitingDetail{Waiting: items[0], Version: int(r.EditVersion), EditedAt: r.EditedAt}
		if w.Fields, err = WaitingFields([]byte(r.Sent), w.Forgotten); err != nil {
			return err
		}
		if r.EditedBy != nil {
			names, err := s.deps.Users.UserNames(ctx, tx, []string{*r.EditedBy})
			if err != nil {
				return err
			}
			w.EditedBy = opt(names[*r.EditedBy])
		}
		w.Form, err = s.form(ctx, tx, q, r)
		return err
	})
	return w, err
}

// form is a record's fields to edit.
func (s *Service) form(ctx context.Context, tx pgx.Tx, q *store.Queries, r store.GetJobadderWaitingRow) ([]WaitingField, error) {
	edits, err := ReadEdits(r.Edits)
	if err != nil {
		return nil, err
	}
	now, _, err := s.valuesOf(ctx, tx, q, r.Entity, r.ID, []byte(r.Record))
	if err != nil {
		return nil, err
	}
	sent, categoryFrom, err := s.valuesOf(ctx, tx, q, r.Entity, r.ID, []byte(r.Sent))
	if err != nil {
		return nil, err
	}
	out := textFields(r.Entity, now, sent, edits)
	e := editing{s: s, tx: tx, q: q}
	for i, f := range out {
		switch f.Name {
		case "status":
			out[i].SentShown = sentStatus([]byte(r.Sent))
		case "category":
			out[i].SentShown, _ = shownText("name", opt(categoryFrom))
		}
		if !isRef(f.Name) {
			continue
		}
		entity := "companies"
		if f.Name == "contact" {
			entity = "contacts"
		}
		value, name, err := e.shown(ctx, entity, now[f.Name])
		if err != nil {
			return nil, err
		}
		out[i].Value, out[i].Shown = value, name
		if value, name, err = e.shown(ctx, entity, sent[f.Name]); err != nil {
			return nil, err
		}
		out[i].Sent, out[i].SentShown = value, name
		if own := sent[f.Name].Value; own != nil { // as JobAdder's record names it
			out[i].SentShown = own
		}
		for _, n := range []**string{&out[i].Shown, &out[i].SentShown} {
			*n, _ = shownText("name", *n)
		}
	}
	return out, nil
}

// shown is a company or contact a record names: its choice id (nil:
// JobAdder gave no record of it), and its name as it is now.
func (e *editing) shown(ctx context.Context, entity string, v Edit) (id, name *string, err error) {
	if v.ID == "" {
		return nil, v.Value, nil
	}
	live := v.ID
	if !(Ref{ID: v.ID}).InHyPlug() {
		r, err := e.given(ctx, entity, v.ID)
		if err != nil || r == nil {
			return nil, v.Value, err
		}
		v.Value = &[]string{ReadWaiting(entity, v.ID, []byte(r.Record)).Name}[0]
		if r.TargetID == nil {
			return &r.ID, v.Value, nil
		}
		live = *r.TargetID
	}
	found, err := e.named(ctx, entity, live)
	if found != nil {
		v.Value = &found.Name
	}
	return &live, v.Value, err
}
