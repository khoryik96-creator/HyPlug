package documents

// A CV's details bring its candidate's profile up to date as they are read
// (internal/app). They could not count then for someone in the Bin, nor when
// the CV came for someone merged into another (jobadder, GivenForDuplicate):
// once they may, those saved with the CV are used (document.count_reading).
// Nothing is read again, so nothing is paid and no poorer reading takes the
// place of a better one.

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// CountAgain has what some CVs say count for the profile of whoever has them
// now, once the caller's transaction is saved. One deleted or in the Bin is
// passed over. One being read again counts too, with what is saved: that
// reading may never end well. One without any details is read (nothing paid).
func (m *Module) CountAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error {
	return m.service.countAgain(ctx, tx, tenantID, ids)
}

func (s *Service) countAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error {
	q := store.New(tx)
	for _, id := range ids {
		// Locked first: a reading being saved ends before (saveParse), or sees what is so now.
		if _, err := q.LockDocument(ctx, id); database.IsNoRows(err) {
			continue
		} else if err != nil {
			return err
		}
		row, err := q.GetDocument(ctx, id)
		if err != nil {
			return err
		}
		if row.BinnedAt != nil || !hasText(row.ExtractedText) {
			continue
		}
		waits := []api.JobKind{api.JobKindDocumentCountReading}
		if row.ParsedProfile == nil {
			waits = readingKinds
		}
		if active, err := jobqueue.Active(ctx, tx, waits, "documentId", id); err != nil {
			return err
		} else if active {
			continue // it counts for whose it is then
		}
		if row.ParsedProfile == nil { // its reading ended while it was in the Bin, or failed
			row.ReadFree = true
			err = s.queueParse(ctx, tx, tenantID, row, jobqueue.RankNormal)
		} else {
			_, err = jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindDocumentCountReading, api.DocumentCountReadingJob{DocumentId: id})
		}
		if err != nil {
			return err
		}
	}
	return nil
}

// CountMissed is CountAgain for a candidate's CVs that were read while they
// were in the Bin, in the transaction that takes them out, before it does. All
// are locked first, in the order a reading takes its locks (its CV, then the
// candidate): one being saved ends before, and one saved after finds them back.
func (m *Module) CountMissed(ctx context.Context, tx pgx.Tx, tenantID, candidateID string) error {
	q := store.New(tx)
	if err := q.LockOwnCVs(ctx, candidateID); err != nil {
		return err
	}
	ids, err := q.MissedReadings(ctx, candidateID)
	if err != nil {
		return err
	}
	return m.CountAgain(ctx, tx, tenantID, ids)
}

// countReading is document.count_reading: what runs when a CV was read, with
// the details saved then.
func (s *Service) countReading(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var p api.DocumentCountReadingJob
	if err := job.Decode(&p); err != nil {
		return err
	}
	q := store.New(tx)
	if _, err := q.LockDocument(ctx, p.DocumentId); database.IsNoRows(err) {
		return nil // deleted since
	} else if err != nil {
		return err
	}
	row, err := q.GetDocument(ctx, p.DocumentId)
	if err != nil || row.BinnedAt != nil || row.ParsedProfile == nil {
		return err
	}
	var profile api.ParsedProfile
	if err := json.Unmarshal(row.ParsedProfile, &profile); err != nil {
		return err
	}
	if s.enrichIndustry != nil { // as saveParse: the company's industries are those of today
		if err := s.enrichIndustry(ctx, tx, &profile); err != nil {
			return err
		}
	}
	return s.readDone(ctx, tx, job.TenantID, row.ID, &profile)
}

// SetMissed records that a CV was read while its candidate was in the Bin
// (CountMissed), or that what it says no longer waits for them.
func (m *Module) SetMissed(ctx context.Context, tx pgx.Tx, documentID string, missed bool) error {
	return store.New(tx).SetReadingMissed(ctx, store.SetReadingMissedParams{DocumentID: documentID, Missed: missed})
}

// ReadAt is when a CV being used was read: now, for a reading the caller's
// transaction saved, or the first time (the zero time: not known).
func (m *Module) ReadAt(ctx context.Context, tx pgx.Tx, documentID string) (time.Time, error) {
	at, err := store.New(tx).ReadingSavedAt(ctx, documentID)
	if database.IsNoRows(err) {
		return time.Time{}, nil
	}
	return at, err
}
