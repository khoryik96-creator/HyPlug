// Package attachments keeps files with a contact, a job or a placement: what
// JobAdder had attached to them (its import brings them over), and those
// added here. A placement's files (an offer letter, a contract) show pay, so
// the database shows them only to those who may see its salary and fee.
//
// Layout (the same in every module):
//
//	attachments.go  the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	service.go      use cases: one transaction each, rules + storage + audit
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/attachments.sql); private to this module
package attachments

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/attachments/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// Subject is a kind of record files are kept with: the owning module's check
// that one is there (and the user may see it), and what it takes, beside this
// module's own permissions, to see its files (See) and to add one (Change too).
type Subject struct {
	Exists      func(ctx context.Context, tx pgx.Tx, id string) (bool, error)
	See, Change []api.Permission
}

// Subjects are the kinds of record (contact, job, placement), passed in by
// internal/app.
type Subjects map[string]Subject

// Users names who added a file (identity module).
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// Module is the attachments module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, files *blob.Store, maxUploadBytes int64, subjects Subjects, users Users) *Module {
	svc := &Service{pool: pool, files: files, subjects: subjects, users: users}
	return &Module{service: svc, HTTP: &HTTP{svc: svc, maxUploadBytes: maxUploadBytes}}
}

// Imported is a file an import brings over (From: jobadder), what it was
// there, and when it was added there (nil: not known).
type Imported struct {
	SubjectType, SubjectID string
	FileName               string
	Data                   []byte
	From                   string
	SourceType             *string
	AddedAt                *time.Time
}

// Has reports whether a contact, job or placement is there to keep files
// with (not gone, nor in the Bin), in the caller's transaction.
func (m *Module) Has(ctx context.Context, tx pgx.Tx, subjectType, id string) (bool, error) {
	return m.service.subjects[subjectType].Exists(ctx, tx, id)
}

// AddImported keeps an import's file with its record (Has it first), in the
// caller's transaction (it audits): the file kept ("": it is empty, or has a
// virus), and undo, which removes the stored file if the transaction rolls
// back. The same file there already is that one. Any type is kept: it is only
// ever downloaded, or shown when the browser can.
func (m *Module) AddImported(ctx context.Context, tx pgx.Tx, tenantID string, in Imported) (id string, undo func(), err error) {
	s, q := m.service, store.New(tx)
	if len(in.Data) == 0 || len(in.Data) > maxBytes {
		return "", nil, nil
	}
	name, sum := FileName(in.FileName), sha256Hex(in.Data)
	id, err = q.SameAttachment(ctx, store.SameAttachmentParams{SubjectType: in.SubjectType, SubjectID: in.SubjectID, FileName: name, Sha256: sum})
	if err == nil || !database.IsNoRows(err) {
		return id, nil, err
	}
	ctype, ok := filekind.Detect(name, in.Data)
	if !ok {
		ctype = "application/octet-stream"
	}
	key := newKey(tenantID)
	if err := s.files.Put(key, in.Data); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeFILEINFECTED {
			return "", nil, nil
		}
		return "", nil, err
	}
	undo = func() { _ = s.files.Delete(key) }
	row, err := q.InsertAttachment(ctx, store.InsertAttachmentParams{SubjectType: in.SubjectType, SubjectID: in.SubjectID, FileName: name,
		ContentType: ctype, SizeBytes: int32(len(in.Data)), Sha256: sum, StorageKey: key, //nolint:gosec // at most maxBytes
		ImportedFrom: &in.From, SourceType: in.SourceType, CreatedAt: in.AddedAt})
	return row.ID, undo, err
}

// Exported is a file as it goes into a copy of a candidate's data.
type Exported struct {
	SubjectID, FileName string
	SourceType          *string
	AddedAt             time.Time
}

// ForExport returns the files kept with these records of a kind, newest
// first, in the caller's transaction: a placement's only for someone who may
// see its pay (row-level security).
func (m *Module) ForExport(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) ([]Exported, error) {
	rows, err := store.New(tx).ListAttachmentsOf(ctx, store.ListAttachmentsOfParams{SubjectType: subjectType, SubjectIds: ids})
	out := make([]Exported, len(rows))
	for i, r := range rows {
		out[i] = Exported{SubjectID: r.SubjectID, FileName: r.FileName, SourceType: r.SourceType, AddedAt: r.CreatedAt}
	}
	return out, err
}

// DeleteFor deletes the files of records deleted for good (subjectType
// contact, job or placement), in the caller's transaction: the stored files
// to remove once it commits.
func (m *Module) DeleteFor(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	q := store.New(tx)
	if err := q.TakeAttachmentSubjects(ctx); err != nil {
		return nil, err
	}
	return q.DeleteSubjectAttachments(ctx, store.DeleteSubjectAttachmentsParams{SubjectType: subjectType, SubjectIds: ids})
}

// MoveContact moves contact fromID's files to toID, inside the transaction
// merging two duplicate contacts.
func (m *Module) MoveContact(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	q := store.New(tx)
	if err := q.TakeAttachmentSubjects(ctx); err != nil {
		return err
	}
	return q.MoveSubjectAttachments(ctx, store.MoveSubjectAttachmentsParams{SubjectType: "contact", FromID: fromID, ToID: toID})
}
