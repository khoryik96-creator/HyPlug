package dictations

import (
	"context"
	"crypto/rand"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// recordingLinkTTL is how long the speech model may fetch a recording.
const recordingLinkTTL = time.Hour

// Service holds the dictations use cases.
type Service struct {
	pool  *pgxpool.Pool
	files *blob.Store
	ai    AI
	now   func() time.Time
}

// Recording is one sent to be read.
type Recording struct {
	Data     []byte
	Language string // en, ms or zh; "" is English
	// Wait is how long the sender waits for the words: one not read by then is
	// not read at all, so a backlog nobody waits for never holds up new ones.
	Wait time.Duration
	// Keep: a part of a recorded call, kept should it not be read for a
	// passing reason, to be read again (Retry).
	Keep bool
	// Names that may be said in it (Names). They are only in its job, never
	// kept with it nor written in the audit entry.
	Names []string
}

// Create keeps a recording until it is read and queues reading it; the
// dictation and its job are committed together. Dictations over an hour old
// (the company's) are deleted on the way, recordings included.
func (s *Service) Create(ctx context.Context, p authz.Principal, r Recording) (api.Dictation, error) {
	code, ok := Language(r.Language)
	lang := api.DictationLanguage(code)
	if !ok {
		return api.Dictation{}, apperr.Validation(apperr.FieldErrors{{Field: "language", Message: "must be en, ms or zh"}})
	}
	names, wrong := Names(r.Names)
	if wrong != "" {
		return api.Dictation{}, apperr.Validation(apperr.FieldErrors{{Field: "names", Message: wrong}})
	}
	kind := AudioKind(r.Data)
	if kind == "" {
		return api.Dictation{}, apperr.New(api.ErrorCodeUNSUPPORTEDMEDIATYPE, "Send a recording: WebM or Ogg (Opus), MP4/M4A, WAV, MP3 or FLAC.")
	}
	var out api.Dictation
	var stored string
	var old []string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		var err error
		if old, _, err = s.forgetOld(ctx, q); err != nil {
			return err
		}
		key := p.TenantID + "/dictation_" + strings.ToLower(rand.Text()) // file names are lower case
		if err := s.files.Put(key, r.Data); err != nil {
			return err
		}
		stored = key
		row, err := q.InsertDictation(ctx, store.InsertDictationParams{Language: string(lang), StorageKey: &key, Keep: r.Keep})
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindDictationTranscribe, api.DictationTranscribeJob{
			DictationId: row.ID, DownloadUrl: s.files.SignedURL(key, recordingLinkTTL), ContentType: kind,
			Language: lang, Hints: Hints, MaxSeconds: MaxSeconds, ReadBy: new(s.now().Add(r.Wait).UTC()),
			Names: jobNames(names),
		}); err != nil {
			return err
		}
		// Who dictated and when; never what was said, nor whose names may be.
		if err := audit.Record(ctx, tx, audit.Entry{Action: "dictation.created", EntityType: "dictation", EntityID: row.ID,
			Changes: map[string]any{"language": string(lang), "bytes": len(r.Data)}}); err != nil {
			return err
		}
		out = toAPI(row)
		return nil
	})
	if err != nil {
		if stored != "" {
			err = errors.Join(err, s.files.Delete(stored)) // rolled back: nothing refers to it
		}
		return out, err
	}
	for _, key := range old {
		_ = s.files.Delete(key) // gone from the database: a recording left over is only space
	}
	return out, nil
}

// jobNames are the names as a job carries them: left out when there are none.
func jobNames(names []string) *[]string {
	if len(names) == 0 {
		return nil
	}
	return &names
}

// forgetOld deletes the company's dictations over an hour old, returning
// the recordings still kept for them (to delete once committed) and how many
// went.
func (s *Service) forgetOld(ctx context.Context, q *store.Queries) ([]string, int, error) {
	rows, err := q.OldDictations(ctx)
	if err != nil || len(rows) == 0 {
		return nil, 0, err
	}
	ids := make([]string, len(rows))
	var keys []string
	for i, r := range rows {
		ids[i] = r.ID
		if r.StorageKey != nil {
			keys = append(keys, *r.StorageKey)
		}
	}
	return keys, len(rows), q.DeleteDictations(ctx, ids)
}

// Get returns one of the person's own dictations.
func (s *Service) Get(ctx context.Context, p authz.Principal, id string) (api.Dictation, error) {
	var out api.Dictation
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).MyDictation(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("dictation")
		}
		if err != nil {
			return err
		}
		out = toAPI(row)
		return nil
	})
	return out, err
}

func toAPI(r store.Dictation) api.Dictation {
	out := api.Dictation{
		Id: r.ID, Status: api.DictationStatus(r.Status), Language: api.DictationLanguage(r.Language), CreatedAt: r.CreatedAt,
	}
	out.Text.SetNull()
	out.Error.SetNull()
	out.Seconds.SetNull()
	if r.Text != nil {
		out.Text.Set(*r.Text)
	}
	if r.Error != nil {
		out.Error.Set(*r.Error)
		out.Silent = r.Status == "failed" && *r.Error == nothingHeard
	}
	out.Retryable = r.Status == "failed" && r.Keep && r.StorageKey != nil // failed for a passing reason, its recording kept
	if r.Seconds != nil {
		out.Seconds.Set(float32(*r.Seconds))
	}
	return out
}
