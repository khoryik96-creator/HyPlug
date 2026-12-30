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
// every file (CVs, formatted CVs, reference files, those in the Bin) by id,
// and the main CV each of the two had before (1.303.0).
type mergeMoved struct {
	Files    []string `json:"files,omitempty"`
	Main     string   `json:"main,omitempty"`     // the duplicate's
	KeptMain string   `json:"keptMain,omitempty"` // that of the one kept
}

// moveNoted moves every file of fromID to toID and returns which. keepMain:
// the main CV among them stays one, as toID's.
func moveNoted(ctx context.Context, tx pgx.Tx, fromID, toID string, keepMain bool) ([]string, error) {
	q := store.New(tx)
	var ids []string
	// The Bin keeps references to CV IDs. Move those CVs with the active ones
	// so they do not disappear when the duplicate candidate is deleted.
	err := withBinnedDocuments(ctx, tx, func() error {
		moved, err := q.MoveDocumentsToCandidateNoted(ctx, store.MoveDocumentsToCandidateNotedParams{FromID: fromID, ToID: toID, KeepMain: keepMain})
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
	theirs, kept, comes, err := mainOfMerged(ctx, tx, fromID, toID)
	if err != nil {
		return nil, err
	}
	ids, err := moveNoted(ctx, tx, fromID, toID, comes)
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Files: ids, Main: theirs, KeptMain: kept})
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
		back, err := q.MoveDocumentsBack(ctx, store.MoveDocumentsBackParams{FromID: toID, ToID: fromID, Ids: mv.Files, KeepMain: true})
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
	if err != nil {
		return "", err
	}
	if missing > 0 {
		return "a CV or file that moved was deleted", nil
	}
	// Each has the main CV they had, unless one was made it since; gone
	// meanwhile, the only one of their own left is it.
	for _, had := range []store.GiveMainBackParams{{ID: mv.Main, CandidateID: fromID}, {ID: mv.KeptMain, CandidateID: toID}} {
		if had.ID == "" {
			continue
		}
		if err := q.GiveMainBack(ctx, had); err != nil {
			return "", err
		}
		if err := settleMain(ctx, tx, had.CandidateID); err != nil {
			return "", err
		}
	}
	return "", nil
}

// MoveCVs moves some of candidate fromID's CVs (those in the Bin too) to
// toID, in the caller's transaction. One deleted since is passed over. Each
// of the two has their main CV settled: the main one may be among them, or
// toID had none.
func (m *Module) MoveCVs(ctx context.Context, tx pgx.Tx, fromID, toID string, ids []string) error {
	main, _, err := mainOf(ctx, tx, fromID)
	if err != nil {
		return err
	}
	comes := false
	if slices.Contains(ids, main) {
		if _, _, comes, err = mainOfMerged(ctx, tx, fromID, toID); err != nil {
			return err
		}
	}
	if err := withBinnedDocuments(ctx, tx, func() error {
		_, err := store.New(tx).MoveDocumentsBack(ctx, store.MoveDocumentsBackParams{FromID: fromID, ToID: toID, Ids: ids, KeepMain: comes})
		return err
	}); err != nil {
		return err
	}
	if err := settleMain(ctx, tx, fromID); err != nil {
		return err
	}
	return settleMain(ctx, tx, toID)
}
