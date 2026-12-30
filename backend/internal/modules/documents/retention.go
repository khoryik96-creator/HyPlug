package documents

import (
	"context"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const (
	formattedLimit = 3
	originalLimit  = OwnCVLimit
	// OwnCVLimit is the most CVs of their own (not formatted) a candidate keeps.
	OwnCVLimit = 4
	// FileLimit is the most files a candidate profile keeps: CVs, formatted
	// CVs and reference files together (1.161.0).
	FileLimit = 8
)

func fileLimitError(files int) *apperr.Error {
	return apperr.New(api.ErrorCodeFILELIMIT, fmt.Sprintf(
		"This profile has %d files: it keeps at most %d (CVs, formatted CVs and reference files together). Delete one first.", files, FileLimit)).
		WithDetail("limit", FileLimit).WithDetail("files", files)
}

// checkFileRoom: room for one more file once `leaving` of the candidate's
// files are replaced (binned in the same transaction). The count takes in
// files the caller may not see; the lock keeps two adds from both fitting.
func checkFileRoom(ctx context.Context, tx pgx.Tx, candidateID string, leaving int) error {
	q := store.New(tx)
	if err := q.LockCandidateCVs(ctx, candidateID); err != nil {
		return err
	}
	files, err := q.CandidateFileCount(ctx, candidateID)
	if err != nil {
		return err
	}
	if int(files)-leaving >= FileLimit {
		return fileLimitError(int(files))
	}
	return nil
}

func cvLimit(formatted bool) int {
	if formatted {
		return formattedLimit
	}
	return originalLimit
}

func cvLimitError(need int, formatted bool) *apperr.Error {
	kind := "non-formatted"
	if formatted {
		kind = "formatted"
	}
	return apperr.New(api.ErrorCodeDOCUMENTLIMIT, fmt.Sprintf("Choose which %s CVs to replace. This candidate can keep %d.", kind, cvLimit(formatted))).
		WithDetail("required", need).WithDetail("limit", cvLimit(formatted))
}

// Binner is the agency's Bin, as documents use it, in the caller's transaction.
type Binner interface {
	// RecordDocument keeps a replaced document in the Bin.
	RecordDocument(ctx context.Context, tx pgx.Tx, tenantID, documentID, label, actorID string) error
	// ForgetDocument takes a document deleted for good while in the Bin out
	// of it (it cannot be restored).
	ForgetDocument(ctx context.Context, tx pgx.Tx, documentID string) error
}

// BinWith records replaced documents in the agency's Bin in the same transaction.
func (m *Module) BinWith(b Binner) { m.service.bin = b }

// CheckFormattedCapacity validates a selection before scheduling CV Studio.
// The same check runs again when its replacement is ready to be saved.
func (m *Module) CheckFormattedCapacity(ctx context.Context, tx pgx.Tx, candidateID string, replace []string) error {
	if err := checkCVSlots(ctx, tx, candidateID, true, replace); err != nil {
		return err
	}
	return checkFileRoom(ctx, tx, candidateID, len(replace))
}

func checkCVSlots(ctx context.Context, tx pgx.Tx, candidateID string, formatted bool, replace []string) error {
	q := store.New(tx)
	if err := q.LockCandidateCVs(ctx, candidateID); err != nil {
		return err
	}
	ids, err := q.CVsInCategory(ctx, store.CVsInCategoryParams{CandidateID: candidateID, Formatted: formatted})
	if err != nil {
		return err
	}
	required := max(0, len(ids)+1-cvLimit(formatted))
	if len(replace) != required {
		return cvLimitError(required, formatted)
	}
	for i, id := range replace {
		if !slices.Contains(ids, id) || slices.Contains(replace[:i], id) {
			return cvLimitError(required, formatted)
		}
	}
	return nil
}

// binReplaced moves CVs that make room for another to the Bin, and returns
// them as they were: the main CV is settled once the other one is in.
func (s *Service) binReplaced(ctx context.Context, tx pgx.Tx, tenantID, actorID string, replace []string) (gone []store.Document, err error) {
	if len(replace) == 0 {
		return nil, nil
	}
	err = withBinnedDocuments(ctx, tx, func() error {
		q := store.New(tx)
		for _, id := range replace {
			row, err := q.GetDocument(ctx, id)
			if err != nil {
				return err
			}
			n, err := q.BinDocument(ctx, id)
			if err != nil {
				return err
			}
			if n != 1 {
				return apperr.NotFound("active document")
			}
			if err := s.bin.RecordDocument(ctx, tx, tenantID, row.ID, binLabel(row.Source, row.FileName), actorID); err != nil {
				return err
			}
			if err := s.cvBinned(ctx, tx, tenantID, row.CandidateID, row.ID, row.Source, true); err != nil {
				return err
			}
			gone = append(gone, row)
		}
		return nil
	})
	return gone, err
}

// DocumentLabel resolves an active CV through its visible candidate.
func (m *Module) DocumentLabel(ctx context.Context, tx pgx.Tx, id string) (string, error) {
	row, err := store.New(tx).GetDocument(ctx, id)
	if database.IsNoRows(err) {
		return "", apperr.NotFound("document")
	}
	if err != nil {
		return "", err
	}
	active, err := m.service.candidates.Exists(ctx, tx, row.CandidateID)
	if err == nil && (!active || row.BinnedAt != nil) {
		return "", apperr.NotFound("active document")
	}
	return binLabel(row.Source, row.FileName), err
}

// binLabel is how a document is named in the Bin. A reference file is not
// named by its file (a referee's name, often): the Bin is seen by roles that
// may not read sensitive notes, and its entry outlives the file's own
// row-level security.
func binLabel(source, fileName string) string {
	if source == SourceReference {
		return "Reference file"
	}
	return fileName
}

// BinActiveDocument frees a slot using the same lock as upload and restore.
func (m *Module) BinActiveDocument(ctx context.Context, tx pgx.Tx, id string) error {
	q := store.New(tx)
	row, err := q.GetDocument(ctx, id)
	if database.IsNoRows(err) {
		return apperr.NotFound("document")
	}
	if err != nil {
		return err
	}
	if err := q.LockCandidateCVs(ctx, row.CandidateID); err != nil {
		return err
	}
	n, err := q.BinDocument(ctx, id)
	if err == nil && n != 1 {
		return apperr.NotFound("active document")
	}
	if err != nil {
		return err
	}
	if err := leftMain(ctx, tx, row); err != nil {
		return err
	}
	return m.service.cvBinned(ctx, tx, row.TenantID, row.CandidateID, row.ID, row.Source, true)
}

// RestoreDocument restores one file from the Bin when its category has room.
func (m *Module) RestoreDocument(ctx context.Context, tx pgx.Tx, id string) error {
	q := store.New(tx)
	row, err := q.GetDocument(ctx, id)
	if database.IsNoRows(err) {
		return apperr.NotFound("document")
	}
	if err != nil {
		return err
	}
	binned, err := m.service.candidates.Binned(ctx, tx, []string{row.CandidateID})
	if err != nil {
		return err
	}
	if len(binned) != 0 {
		return apperr.New(api.ErrorCodeBINRESTORECONFLICT, "Restore the candidate before restoring their CV.")
	}
	var full error
	if IsCV(row.Source) { // a reference file takes no CV's slot
		full = checkCVSlots(ctx, tx, row.CandidateID, row.Source == "formatted", nil)
	}
	if err := full; err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeDOCUMENTLIMIT {
			return apperr.New(api.ErrorCodeBINRESTORECONFLICT, "This candidate's CV category is full. Free a slot before restoring this CV.")
		}
		return err
	}
	if err := checkFileRoom(ctx, tx, row.CandidateID, 0); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeFILELIMIT {
			return apperr.New(api.ErrorCodeBINRESTORECONFLICT, fmt.Sprintf("This candidate keeps at most %d files and has as many. Delete one before restoring this file.", FileLimit))
		}
		return err // a fault, not a full profile
	}
	n, err := q.RestoreBinnedDocument(ctx, id)
	if err == nil && n != 1 {
		return apperr.NotFound("binned document")
	}
	if err != nil {
		return err
	}
	if err := restoredMain(ctx, tx, row); err != nil {
		return err
	}
	return m.service.cvBinned(ctx, tx, row.TenantID, row.CandidateID, row.ID, row.Source, false)
}

// PurgeDocument removes a binned document and returns the files to delete after commit.
func (m *Module) PurgeDocument(ctx context.Context, tx pgx.Tx, id string) ([]string, error) {
	if err := m.service.whenGoing(ctx, tx, id); err != nil {
		return nil, err
	}
	row, err := store.New(tx).PurgeBinnedDocument(ctx, id)
	if database.IsNoRows(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	keys := []string{row.StorageKey}
	if row.PdfKey != nil {
		keys = append(keys, *row.PdfKey)
	}
	return keys, nil
}

// withBinnedDocuments lets the caller update documents that are entering or
// already in the Bin, without widening visibility for the rest of the transaction.
func withBinnedDocuments(ctx context.Context, tx pgx.Tx, run func() error) error {
	var previous string
	if err := tx.QueryRow(ctx, "SELECT coalesce(current_setting('app.show_binned', true), '')").Scan(&previous); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "SELECT set_config('app.show_binned', 'on', true)"); err != nil {
		return err
	}
	if err := run(); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, "SELECT set_config('app.show_binned', $1, true)", previous)
	return err
}
