package notes

// The records someone was in touch with lately: what the lists' "quiet for"
// filter leaves out (1.288.0). It counts what their Last contact shows.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// InTouchSince returns the candidates, contacts or companies someone was in
// touch with since then, by the notes and emails the user may read, in the
// caller's transaction. A company's contacts count as the company. An id may
// be there twice, or be of a record that is gone.
func (m *Module) InTouchSince(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType string, since time.Time) ([]string, error) {
	ids, err := store.New(tx).InTouchSince(ctx, store.InTouchSinceParams{SubjectType: subjectType, Since: since})
	if err != nil {
		return nil, err
	}
	if subjectType == "company" { // emails are to people
		if !p.Can(api.PermissionContactsRead) {
			return ids, nil
		}
		people, err := m.InTouchSince(ctx, tx, p, "contact", since)
		if err != nil {
			return nil, err
		}
		theirs, err := m.service.reached.CompaniesOf(ctx, tx, people)
		return append(ids, theirs...), err
	}
	if !p.Can(api.PermissionEmailsRead) {
		return ids, nil
	}
	emailed, err := m.service.reached.EmailedSince(ctx, tx, subjectType, since)
	return append(ids, emailed...), err
}
