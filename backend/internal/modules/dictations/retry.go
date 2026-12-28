package dictations

import (
	"context"
	"io"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// notRetryable is said for a dictation that cannot be read again.
const notRetryable = "This recording cannot be read again (it was read, failed for good, or is still being read): send it again."

// Retry reads again one of the person's own dictations that failed for a
// passing reason (its recording kept: not read in time while the speech
// reader was busy or restarting). It is reading once more, with a fresh
// link and wait and the names sent again, in the same transaction as its job.
func (s *Service) Retry(ctx context.Context, p authz.Principal, id string, wait time.Duration, sent []string) (api.Dictation, error) {
	var out api.Dictation
	names, wrong := Names(sent)
	if wrong != "" {
		return out, apperr.Validation(apperr.FieldErrors{{Field: "names", Message: wrong}})
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.RetryDictation(ctx, id)
		if database.IsNoRows(err) {
			if _, err := q.MyDictation(ctx, id); database.IsNoRows(err) {
				return apperr.NotFound("dictation")
			} else if err != nil {
				return err
			}
			return apperr.New(api.ErrorCodeDICTATIONNOTRETRYABLE, notRetryable)
		}
		if err != nil {
			return err
		}
		kind, err := s.kindOf(*row.StorageKey) // kept: RetryDictation requires it
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindDictationTranscribe, api.DictationTranscribeJob{
			DictationId: row.ID, DownloadUrl: s.files.SignedURL(*row.StorageKey, recordingLinkTTL), ContentType: kind,
			Language: api.DictationLanguage(row.Language), Hints: Hints, MaxSeconds: MaxSeconds, ReadBy: new(s.now().Add(wait).UTC()),
			Names: jobNames(names),
		}); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "dictation.retried", EntityType: "dictation", EntityID: row.ID}); err != nil {
			return err
		}
		out = toAPI(row)
		return nil
	})
	return out, err
}

// kindOf is the kind of recording kept under key (by its first bytes); a
// recording no longer there cannot be read again.
func (s *Service) kindOf(key string) (string, error) {
	f, err := s.files.Open(key)
	if err != nil {
		return "", apperr.New(api.ErrorCodeDICTATIONNOTRETRYABLE, notRetryable)
	}
	defer func() { _ = f.Close() }()
	head := make([]byte, 16)
	n, err := io.ReadFull(f, head)
	if err != nil && n == 0 {
		return "", apperr.New(api.ErrorCodeDICTATIONNOTRETRYABLE, notRetryable)
	}
	kind := AudioKind(head[:n])
	if kind == "" {
		return "", apperr.New(api.ErrorCodeDICTATIONNOTRETRYABLE, notRetryable)
	}
	return kind, nil
}
