package notes

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// DeleteFor deletes the notes on records deleted for good (the Bin):
// subjectType candidate, contact, company or job. It answers with the ids of
// the notes deleted.
func (m *Module) DeleteFor(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	return store.New(tx).DeleteSubjectNotes(ctx, store.DeleteSubjectNotesParams{SubjectType: subjectType, SubjectIds: ids})
}

// HoldOwn says whether p wrote note id and it is still there, and keeps it
// there until the transaction ends, for what is made to go with it when it is
// deleted (a reminder's placeholder on the calendar).
func (m *Module) HoldOwn(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (bool, error) {
	writer := ""
	err := database.AsSystem(ctx, tx, p.TenantID, func() error {
		var err error
		writer, err = store.New(tx).HoldNote(ctx, id)
		return err
	})
	if database.IsNoRows(err) {
		return false, nil
	}
	return writer == p.UserID, err
}
