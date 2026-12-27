package bin

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/bin/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

func (s *Service) recordDocument(ctx context.Context, tx pgx.Tx, tenantID, id, name, actorID string) error {
	actor := "HyPlug"
	if actorID != "" {
		names, err := s.deps.Users.UserNames(ctx, tx, []string{actorID})
		if err != nil {
			return err
		}
		if names[actorID] != "" {
			actor = names[actorID]
		}
	}
	q := store.New(tx)
	entry, err := q.InsertDocumentBinEntry(ctx, store.InsertDocumentBinEntryParams{
		RecordID: id, Label: name, BinnedBy: actorID, BinnedName: actor, PurgeAfter: time.Now().Add(Keep),
	})
	if err != nil {
		return err
	}
	if _, err := jobqueue.EnqueueAt(ctx, tx, tenantID, api.JobKindBinPurge, api.BinPurgeJob{EntryId: entry.ID}, entry.PurgeAfter); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "document.binned", EntityType: "document", EntityID: id})
}

func (s *Service) forgetDocument(ctx context.Context, tx pgx.Tx, id string) error {
	_, err := store.New(tx).ForgetDocumentBinEntries(ctx, id)
	return err
}

func (s *Service) restoreReplaced(ctx context.Context, tx pgx.Tx, id string) (bool, error) {
	q := store.New(tx)
	if err := q.ShowBinned(ctx); err != nil {
		return false, err
	}
	entry, err := q.ReplacedDocumentBinEntry(ctx, id)
	if database.IsNoRows(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	err = s.deps.Files.RestoreDocument(ctx, tx, id)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeBINRESTORECONFLICT {
		return false, nil // no room: it stays
	}
	if err != nil {
		return false, err
	}
	if _, err := q.DeleteBinEntry(ctx, entry.ID); err != nil {
		return false, err
	}
	return true, audit.Record(ctx, tx, audit.Entry{Action: "document.restored", EntityType: "document", EntityID: id})
}
