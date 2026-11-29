// Package dictations is speech to text for notes and emails: a person
// records what they would type (a screening or reference call's notes, an
// email), the speech model on the company's own server (Whisper, in the
// Python AI worker) reads it into text, and they edit it where it lands. The
// recording is deleted as soon as it is read and never goes to an AI
// provider; the text is kept only for its speaker to fetch (an hour).
//
// Layout (the same in every module):
//
//	dictations.go  the module's public API: what internal/app and other modules may use
//	domain.go      the rules, as pure functions on plain values (unit tested)
//	service.go     use cases: one transaction each, rules + storage + audit
//	jobs.go        the speech model's answer, and a reading given up
//	http.go        HTTP handlers: contract types <-> service calls; no business rules
//	internal/store generated SQL (db/queries/dictations.sql); private to this module
package dictations

import (
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Module is the dictations module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module: recordings are kept in files until read.
func New(pool *pgxpool.Pool, files *blob.Store) *Module {
	svc := &Service{pool: pool, files: files, now: time.Now}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// JobHandlers are the module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindDictationTranscribed: m.service.saveTranscribed}
}

// DeadJobHandlers say a recording could not be read when the speech model
// gave up on it (an error on every attempt), and delete the recording.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindDictationTranscribe: m.service.transcribeDead}
}
