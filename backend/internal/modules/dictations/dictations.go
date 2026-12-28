// Package dictations is speech to text for notes and emails: a person
// records what they would type (a screening or reference call's notes, an
// email), speech models on the company's own server (fast readers of English,
// Malay and Chinese, and Whisper for what they do not make out; in Python)
// read it into text, and they edit it where it lands. The recording is deleted
// as soon as it is read and never goes to an AI provider (a recorded call's
// part not read in time, keep, is kept to read again: an hour at most,
// ForgetOld); the text is kept only for its speaker to fetch (an hour). A
// call's notes, spoken in any order, can then be sorted into the call's
// sections by the company's AI, with every number hidden from it.
//
// Layout (the same in every module):
//
//	dictations.go  the module's public API: what internal/app and other modules may use
//	domain.go      the rules, as pure functions on plain values (unit tested)
//	service.go     use cases: one transaction each, rules + storage + audit
//	jobs.go        the speech model's answer, and a reading given up
//	speed.go       how fast recordings are read, for the server's checks and alert emails
//	sort.go        a call's notes sorted into its sections by the AI (sort_domain.go: numbers hidden from it)
//	sort_part.go   what the AI has written of a sort so far, shown while it writes the rest
//	http.go        HTTP handlers: contract types <-> service calls; no business rules
//	internal/store generated SQL (db/queries/dictations.sql); private to this module
package dictations

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// AI is the company's AI (for sorting notes): whether it may be asked for a
// feature now (and which provider), and its tokens recorded.
type AI interface {
	Allowed(ctx context.Context, tx pgx.Tx, tenantID, feature string) (*api.AiAccess, bool, error)
	RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
}

// Module is the dictations module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module: recordings are kept in files until read; ai sorts notes (nil: never).
func New(pool *pgxpool.Pool, files *blob.Store, ai AI) *Module {
	svc := &Service{pool: pool, files: files, ai: ai, now: time.Now}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// ForgetOld deletes every company's dictations over an hour old, with the
// recordings still kept for them (a part of a recorded call kept to read
// again included), also at a company where nobody dictates any more: the
// worker's hourly upkeep. It returns how many went.
func (m *Module) ForgetOld(ctx context.Context) (int, error) {
	tenants, err := store.New(m.service.pool).OldDictationTenants(ctx)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, tenant := range tenants {
		var keys []string
		var count int
		err := database.InTx(ctx, m.service.pool, authz.System(tenant), func(tx pgx.Tx) error {
			var err error
			keys, count, err = m.service.forgetOld(ctx, store.New(tx))
			return err
		})
		if err != nil {
			return n, err
		}
		n += count
		for _, key := range keys {
			_ = m.service.files.Delete(key) // gone from the database: a recording left over is only space
		}
	}
	return n, nil
}

// JobHandlers are the module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindDictationTranscribed: m.service.saveTranscribed, api.JobKindDictationSorted: m.service.saveSorted,
		api.JobKindDictationSortPart: m.service.saveSortPart}
}

// DeadJobHandlers say a recording could not be read when the speech model
// gave up on it (an error on every attempt), and delete the recording; a
// second reading given up leaves the words of the first.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindDictationTranscribe: m.service.transcribeDead, api.JobKindDictationWhisper: m.service.whisperDead,
		api.JobKindDictationSort: m.service.sortDead}
}
