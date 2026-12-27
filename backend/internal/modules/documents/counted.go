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

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// CountAgain has what some CVs say count for the profile of whoever has them
// now, once the caller's transaction is saved. One not read yet, deleted or in
// the Bin is passed over. One being read again counts too, with what is saved:
// that reading may never end well.
func (m *Module) CountAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error {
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
		if row.BinnedAt != nil || row.ParsedProfile == nil {
			continue
		}
		if active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindDocumentCountReading}, "documentId", id); err != nil {
			return err
		} else if active {
			continue // it counts for whose it is then
		}
		if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindDocumentCountReading, api.DocumentCountReadingJob{DocumentId: id}); err != nil {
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
	return s.readDone(ctx, tx, job.TenantID, row.ID, &profile)
}

// Counted records that a CV's details brought its candidate's profile up to
// date, in the caller's transaction; CountedBefore says whether they were the
// last to, for that candidate and saying the same; Missed that the candidate
// was in the Bin.
func (m *Module) Counted(ctx context.Context, tx pgx.Tx, documentID string) error {
	return store.New(tx).SetReadingCounted(ctx, documentID)
}

func (m *Module) CountedBefore(ctx context.Context, tx pgx.Tx, documentID string) (bool, error) {
	return store.New(tx).ReadingCountedBefore(ctx, documentID)
}

func (m *Module) Missed(ctx context.Context, tx pgx.Tx, documentID string) error {
	return store.New(tx).SetReadingMissed(ctx, documentID)
}
