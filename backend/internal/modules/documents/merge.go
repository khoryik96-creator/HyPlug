package documents

import (
	"context"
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
	// The Bin keeps references to CV IDs. Move those CVs with the active ones
	// so they do not disappear when the duplicate candidate is deleted.
	return withBinnedDocuments(ctx, tx, func() error {
		if _, err := q.MoveDocumentsToCandidate(ctx, store.MoveDocumentsToCandidateParams{FromID: fromID, ToID: toID}); err != nil {
			return err
		}
		// Reference files the person merging may not see go too (00270).
		return q.MoveReferenceFiles(ctx, store.MoveReferenceFilesParams{FromID: fromID, ToID: toID})
	})
}
