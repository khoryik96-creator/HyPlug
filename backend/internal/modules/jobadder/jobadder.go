// Package jobadder is the JobAdder archive (1.193.0): an agency's history in
// JobAdder, brought in exactly as MigratorX extracted it (hp
// jobadder-import), kept read-only, found in candidate search and brought
// into HyPlug a person at a time ("Bring into HyPlug", through the one
// duplicate check). Nothing is cleaned, renamed, merged or worked out on the
// way in; a person's pay fields are kept apart, behind
// candidates.compensation:read.
//
// Layout (the same in every module):
//
//	jobadder.go     the module's public API: what internal/app and other modules may use
//	domain*.go      the rules, as pure functions on plain values (unit tested)
//	import*.go      hp jobadder-import (internal/export reads MigratorX's export)
//	service.go      use cases: one transaction each, rules + storage + audit
//	bring.go        Bring into HyPlug
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/jobadder.sql); private to this module
package jobadder

import (
	"context"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Files is the file store the archive's files are kept in (each checked for
// viruses as it is put).
type Files interface {
	Put(key string, data []byte) error
	Delete(key string) error
	Open(key string) (*os.File, error)
}

// Incoming is an archive person as the candidates module takes them.
type Incoming struct {
	FirstName, LastName                                                         string
	Email, Phone, AltPhone, LinkedinURL, CurrentTitle, CurrentCompany, Location *string
}

// Brought is who they are in HyPlug now.
type Brought struct {
	CandidateID string
	Joined      bool
	By          string // email, linkedin or phone ("" when made)
	Filled      []string
}

// Candidates brings someone in through the one duplicate check, in the
// caller's transaction (the candidates module).
type Candidates interface {
	BringIn(ctx context.Context, tx pgx.Tx, p authz.Principal, in Incoming) (Brought, error)
}

// Notes writes a note in the caller's transaction (the notes module).
type Notes interface {
	AddNote(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, kind, body string, sensitive bool) (string, error)
}

// Documents keeps a CV for a candidate in the caller's transaction (the
// documents module): added is false when the profile has no room for it or
// HyPlug does not take its kind; undo removes a file kept, if the
// transaction rolls back.
type Documents interface {
	AddCV(ctx context.Context, tx pgx.Tx, tenantID, candidateID, fileName string, data []byte) (added bool, undo func(), err error)
}

// Deps are the other modules the archive uses (wired in internal/app).
type Deps struct {
	Candidates Candidates
	Notes      Notes
	Documents  Documents
}

// Module is the jobadder module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, files Files, deps Deps) *Module {
	svc := &Service{pool: pool, files: files, deps: deps}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// Import runs hp jobadder-import.
func (m *Module) Import(ctx context.Context, opts ImportOptions) (ImportCounts, error) {
	return m.service.Import(ctx, opts)
}
