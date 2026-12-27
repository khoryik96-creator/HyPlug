package documents

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// MoveCandidate moves this module's records about candidate fromID to toID,
// inside the transaction merging two duplicate candidates.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// roomForBoth refuses a merge whose CVs or files together exceed what one
// profile may keep.
func roomForBoth(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	q := store.New(tx)
	ids := []string{fromID, toID}
	slices.Sort(ids)
	for _, id := range ids {
		if err := q.LockCandidateCVs(ctx, id); err != nil {
			return err
		}
	}
	for _, formatted := range []bool{false, true} {
		var total int
		for _, id := range ids {
			files, err := q.CVsInCategory(ctx, store.CVsInCategoryParams{CandidateID: id, Formatted: formatted})
			if err != nil {
				return err
			}
			total += len(files)
		}
		if total > cvLimit(formatted) {
			category := "non-formatted"
			if formatted {
				category = "formatted"
			}
			return apperr.New(api.ErrorCodeDOCUMENTLIMIT, fmt.Sprintf("These candidates have %d %s CVs together. The merged profile can keep %d.", total, category, cvLimit(formatted)))
		}
	}
	files := 0
	for _, id := range ids {
		n, err := q.CandidateFileCount(ctx, id)
		if err != nil {
			return err
		}
		files += int(n)
	}
	if files > FileLimit {
		return apperr.New(api.ErrorCodeFILELIMIT, fmt.Sprintf("These candidates have %d files together (CVs, formatted CVs and reference files). The merged profile can keep %d: delete some first.", files, FileLimit)).
			WithDetail("limit", FileLimit).WithDetail("files", files)
	}
	return nil
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// every file (CVs, formatted CVs, reference files, those in the Bin) by id.
type mergeMoved struct {
	Files []string `json:"files,omitempty"`
}

// moveNoted moves every file of fromID to toID and returns which.
func moveNoted(ctx context.Context, tx pgx.Tx, fromID, toID string) ([]string, error) {
	q := store.New(tx)
	var ids []string
	// The Bin keeps references to CV IDs. Move those CVs with the active ones
	// so they do not disappear when the duplicate candidate is deleted.
	err := withBinnedDocuments(ctx, tx, func() error {
		moved, err := q.MoveDocumentsToCandidateNoted(ctx, store.MoveDocumentsToCandidateNotedParams{FromID: fromID, ToID: toID})
		if err != nil {
			return err
		}
		// Reference files the person merging may not see go too (00270).
		hidden, err := q.MoveReferenceFilesNoted(ctx, store.MoveReferenceFilesNotedParams{FromID: fromID, ToID: toID})
		ids = append(moved, hidden...)
		return err
	})
	return ids, err
}

// MoveCandidateKeeping moves as MoveCandidate does (when both fit in one
// profile) and returns which files moved (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	if err := roomForBoth(ctx, tx, fromID, toID); err != nil {
		return nil, err
	}
	ids, err := moveNoted(ctx, tx, fromID, toID)
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Files: ids})
}

// MoveCandidateBack puts the files a merge moved back on fromID (those in
// the Bin and reference files the person may not see too), or says one was
// deleted since (candidates.UndoableMover).
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	q := store.New(tx)
	missing := 0
	err := withBinnedDocuments(ctx, tx, func() error {
		back, err := q.MoveDocumentsBack(ctx, store.MoveDocumentsBackParams{FromID: toID, ToID: fromID, Ids: mv.Files})
		if err != nil {
			return err
		}
		rest := slices.DeleteFunc(slices.Clone(mv.Files), func(id string) bool { return slices.Contains(back, id) })
		if len(rest) == 0 {
			return nil
		}
		hidden, err := q.MoveReferenceFilesNoted(ctx, store.MoveReferenceFilesNotedParams{FromID: toID, ToID: fromID, OnlyIds: rest})
		missing = len(rest) - len(hidden)
		return err
	})
	if err != nil || missing == 0 {
		return "", err
	}
	return "a CV or file that moved was deleted", nil
}

// MoveCVs moves some of candidate fromID's CVs (those in the Bin too) to
// toID, in the caller's transaction. One deleted since is passed over.
func (m *Module) MoveCVs(ctx context.Context, tx pgx.Tx, fromID, toID string, ids []string) error {
	return withBinnedDocuments(ctx, tx, func() error {
		_, err := store.New(tx).MoveDocumentsBack(ctx, store.MoveDocumentsBackParams{FromID: fromID, ToID: toID, Ids: ids})
		return err
	})
}

// ReadAgain has some CVs read already read again (nothing paid), in the
// caller's transaction: what they say counts now for whose they are, and did
// not before. One that did only fills what is empty. One deleted or in the Bin
// is passed over.
func (m *Module) ReadAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error {
	return m.service.readAgain(ctx, tx, tenantID, ids)
}

// ReadMissed has a candidate's CVs that were read while they were in the Bin
// read again (nothing paid), in the transaction that takes them out, before it
// does: their profile was not there to bring up to date. All are locked first,
// in the order a reading takes its locks (its CV, then the candidate): one
// being saved ends before, and one saved after finds them back.
func (m *Module) ReadMissed(ctx context.Context, tx pgx.Tx, tenantID, candidateID string) error {
	q := store.New(tx)
	if err := q.LockOwnCVs(ctx, candidateID); err != nil {
		return err
	}
	ids, err := q.CVsReadHidden(ctx, candidateID)
	if err != nil {
		return err
	}
	return m.service.readAgain(ctx, tx, tenantID, ids)
}

// What a CV's reading became for its candidate's profile (00372).
const (
	UseCounted = "counted" // the profile was brought up to date from it
	UseRefill  = "refill"  // it was, and the next reading only fills what is empty
	UseOlder   = "older"   // it was not their newest
	UseHeld    = "held"    // it came for someone merged into them
	UseHidden  = "hidden"  // they were in the Bin
)

// ReadingUse is what a CV's readings became for its candidate's profile so far
// ("": not known), in the caller's transaction.
func (m *Module) ReadingUse(ctx context.Context, tx pgx.Tx, documentID string) (string, error) {
	r, err := store.New(tx).GetReading(ctx, documentID)
	if database.IsNoRows(err) || (err == nil && r.ProfileUse == nil) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return *r.ProfileUse, nil
}

// SetReadingUse says what the reading of a CV just saved became for its
// candidate's profile ("": not known), in the caller's transaction. One that
// counted before stays so.
func (m *Module) SetReadingUse(ctx context.Context, tx pgx.Tx, documentID, use string) error {
	p := store.SetReadingUseParams{DocumentID: documentID}
	if use != "" {
		p.ProfileUse = &use
	}
	return store.New(tx).SetReadingUse(ctx, p)
}

func (s *Service) readAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error {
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
		if active, err := jobqueue.Active(ctx, tx, readingKinds, "documentId", id); err != nil {
			return err
		} else if active {
			continue // not saved yet: it ends for whose it is then
		}
		if err := q.RefillFromReading(ctx, id); err != nil {
			return err
		}
		row.ReadFree = true
		if err := s.queueParse(ctx, tx, tenantID, row, jobqueue.RankNormal); err != nil {
			return err
		}
	}
	return nil
}
