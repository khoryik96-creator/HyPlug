package savedviews

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/savedviews/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Service holds the saved_views use cases. Audit entries say which list a
// view is of, never its name or what it looks for.
type Service struct {
	pool *pgxpool.Pool
}

// List returns the person's own views of one list, the oldest first.
func (s *Service) List(ctx context.Context, p authz.Principal, kind string) ([]SavedView, error) {
	var out []SavedView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).ListSavedViews(ctx, kind)
		if err != nil {
			return err
		}
		out = make([]SavedView, len(rows))
		for i, r := range rows {
			if out[i], err = fromRow(r); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

// Create saves a view.
func (s *Service) Create(ctx context.Context, p authz.Principal, kind, name string, query map[string]any) (SavedView, error) {
	var errs apperr.FieldErrors
	name = cleanName(name, &errs)
	kept := written(query, &errs)
	if err := errs.Err(); err != nil {
		return SavedView{}, err
	}
	var out SavedView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		n, err := q.CountSavedViews(ctx, kind)
		if err != nil {
			return err
		}
		if n >= maxViews {
			return refused("you have 50 saved views of this list: delete one first")
		}
		row, err := q.InsertSavedView(ctx, store.InsertSavedViewParams{Kind: kind, Name: name, Query: kept})
		if err != nil {
			return takenOr(err)
		}
		if out, err = fromRow(row); err != nil {
			return err
		}
		return record(ctx, tx, "saved_view.created", row.ID, kind)
	})
	return out, err
}

// Update renames a view (name) or saves what it shows anew (query), each
// left alone when nil.
func (s *Service) Update(ctx context.Context, p authz.Principal, id string, name *string, query *map[string]any) (SavedView, error) {
	var errs apperr.FieldErrors
	in := store.UpdateSavedViewParams{ID: id}
	if name != nil {
		clean := cleanName(*name, &errs)
		in.Name = &clean
	}
	if query != nil {
		in.Query = written(*query, &errs)
	}
	if err := errs.Err(); err != nil {
		return SavedView{}, err
	}
	var out SavedView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).UpdateSavedView(ctx, in)
		if database.IsNoRows(err) {
			return apperr.NotFound("saved view")
		}
		if err != nil {
			return takenOr(err)
		}
		if out, err = fromRow(row); err != nil {
			return err
		}
		return record(ctx, tx, "saved_view.updated", id, row.Kind)
	})
	return out, err
}

// Delete removes a view.
func (s *Service) Delete(ctx context.Context, p authz.Principal, id string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		kind, err := store.New(tx).DeleteSavedView(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("saved view")
		}
		if err != nil {
			return err
		}
		return record(ctx, tx, "saved_view.deleted", id, kind)
	})
}

func record(ctx context.Context, tx pgx.Tx, action, id, kind string) error {
	return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "saved_view", EntityID: id, Changes: map[string]any{"kind": kind}})
}

// takenOr says when the name is one of the person's views already, or when
// what it keeps is longer as the database writes it than it takes.
func takenOr(err error) error {
	if database.IsUniqueViolation(err, "saved_view_name_key") {
		return refused("you have a view with this name already")
	}
	if database.IsCheckViolation(err, "saved_view_query_check") {
		return apperr.Validation(apperr.FieldErrors{{Field: "query", Message: "is too long to keep"}})
	}
	return err
}

func refused(why string) error {
	return apperr.Validation(apperr.FieldErrors{{Field: "name", Message: why}})
}

func fromRow(r store.SavedView) (SavedView, error) {
	out := SavedView{ID: r.ID, Kind: r.Kind, Name: r.Name, CreatedAt: r.CreatedAt}
	return out, json.Unmarshal(r.Query, &out.Query)
}
