// Package notes keeps notes on candidates, jobs, companies and contacts
// (screening, interview, call or general), and serves each record's activity:
// what changed, who changed it and when, read from the audit log. Notes marked
// sensitive (e.g. salary talks) are invisible without notes.sensitive:read,
// enforced by the database too.
//
// Layout (the same in every module):
//
//	notes.go        the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	service.go      use cases: one transaction each, rules + storage + audit
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/notes.sql); private to this module
package notes

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Exists reports whether a record exists in tx's tenant.
type Exists func(ctx context.Context, tx pgx.Tx, id string) (bool, error)

// Subjects maps a subject type (candidate, job, company, contact) to the
// owning module's check, passed in by internal/app.
type Subjects map[string]Exists

// Touch notes that someone did something with a record (contacts and
// companies keep when they were last touched: 00206).
type Touch func(ctx context.Context, tx pgx.Tx, id string) error

// TouchWith tells the module which subject types to mark as touched when a
// note is written on them (by subject type: company, contact).
func (m *Module) TouchWith(t map[string]Touch) { m.service.touch = t }

// Deleted is told of a note deleted, in its transaction (a screening call
// whose note it was goes too: the candidates module, 1.127.0).
type Deleted func(ctx context.Context, tx pgx.Tx, noteID string) error

// WhenDeleted adds what is told of each note deleted.
func (m *Module) WhenDeleted(f Deleted) { m.service.deleted = append(m.service.deleted, f) }

// Reminder is a note's reminder for its author on a day (/date in it).
type Reminder struct {
	UserID, Title          string
	DueOn                  time.Time
	NoteID                 string
	SubjectType, SubjectID string
}

// Remind keeps a note's reminder (as a task: the automations module), in
// the note's transaction.
type Remind func(ctx context.Context, tx pgx.Tx, r Reminder) error

// RemindWith tells the module how a note's reminders are kept.
func (m *Module) RemindWith(f Remind) { m.service.remind = f }

// Reminded is the days a note reminds of already (anyone's, done or not),
// in the caller's transaction.
type Reminded func(ctx context.Context, tx pgx.Tx, noteID string) ([]time.Time, error)

// RemindedWith tells the module where a note's reminders are read back: an
// edit with /date adds only the days it does not remind of yet (1.184.1).
func (m *Module) RemindedWith(f Reminded) { m.service.reminded = f }

// Retitle gives a note's reminders not done yet a new title (its words were
// edited), in the edit's transaction.
type Retitle func(ctx context.Context, tx pgx.Tx, noteID, title string) error

// RetitleWith tells the module how an edited note's reminders are retitled.
func (m *Module) RetitleWith(f Retitle) { m.service.retitle = f }

// Users is what this module needs from the identity module: names, and for
// tagging teammates with @, the company's active users and each as the app
// acts for them (false when they are not an active user).
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	Teammates(ctx context.Context, tx pgx.Tx) ([]Teammate, error)
	PrincipalFor(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error)
}

// Module is the notes module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, subjects Subjects, users Users) *Module {
	svc := &Service{pool: pool, subjects: subjects, users: users}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// AddNote writes a note for p in the caller's transaction (e.g. a screening
// call's), with the same rules as one written on its own; it returns its id.
func (m *Module) AddNote(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, kind, body string, sensitive bool) (string, error) {
	n, err := m.service.createIn(ctx, tx, p, Draft{SubjectType: subjectType, SubjectID: subjectID, Kind: kind, Body: body, Sensitive: sensitive})
	return n.ID, err
}
