package dictations

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/dictations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// gaveUp is what a person is told when the speech model could not read a
// recording on any attempt.
const gaveUp = "The recording could not be read: try again, or type it."

// nothingHeard is the answer for a recording with no words in it. The API
// marks it silent, so one piece of a longer recording (a pause in a call)
// is taken as empty rather than lost.
const nothingHeard = "Nothing was heard: check the microphone and speak again."

// saveTranscribed handles dictation.transcribed: the text read (or why not)
// is kept for the person who spoke, and the recording is deleted, unless it
// failed for a passing reason (temporary): then it is kept to read again.
func (s *Service) saveTranscribed(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.DictationTranscribedJob
	if err := job.Decode(&in); err != nil {
		return err
	}
	text := Tidy(nullableString(in.Text))
	why := nullableString(in.Error)
	status := "done"
	if why != nil || text == nil {
		status = "failed"
		if why == nil {
			w := nothingHeard
			why = &w
		}
		text = nil
	}
	var seconds *float64
	if v, err := in.Seconds.Get(); err == nil {
		f := float64(v)
		seconds = &f
	}
	keep := status == "failed" && in.Temporary != nil && *in.Temporary
	return s.finish(ctx, tx, in.DictationId, status, text, why, seconds, keep)
}

// transcribeDead handles a dictation.transcribe job given up: the recording
// is kept to read again, unless no reading can ever have it (too large, or
// gone from the server).
func (s *Service) transcribeDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in api.DictationTranscribeJob
	if err := job.Decode(&in); err != nil {
		return nil //nolint:nilerr // an invalid job names no dictation to mark
	}
	why := gaveUp
	return s.finish(ctx, tx, in.DictationId, "failed", nil, &why, nil, !DeadForGood(job.LastError))
}

// finish records how a reading ended and deletes the recording (after the
// row says it is gone, so a failed delete only leaves space used); keep: it
// failed for a passing reason, and the recording is kept to read again (the
// worker's hourly upkeep deletes it after an hour if nobody does). Only a
// part of a recorded call (keep) is kept: nothing else is ever read again.
func (s *Service) finish(ctx context.Context, tx pgx.Tx, id, status string, text, why *string, seconds *float64, keep bool) error {
	q := store.New(tx)
	row, err := q.LockDictation(ctx, id)
	if database.IsNoRows(err) {
		return nil // over an hour old: deleted meanwhile
	}
	if err != nil {
		return err
	}
	if row.Status != "reading" {
		return nil // already answered (a job run twice)
	}
	if keep && row.Keep && row.StorageKey != nil {
		return q.FailDictationKeepingRecording(ctx, store.FailDictationKeepingRecordingParams{ID: id, Error: why})
	}
	if err := q.FinishDictation(ctx, store.FinishDictationParams{ID: id, Status: status, Text: text, Error: why, Seconds: seconds}); err != nil {
		return err
	}
	if row.StorageKey != nil {
		_ = s.files.Delete(*row.StorageKey) // the row no longer refers to it either way
	}
	return nil
}

func nullableString(n interface{ Get() (string, error) }) *string {
	v, err := n.Get()
	if err != nil {
		return nil
	}
	return &v
}
