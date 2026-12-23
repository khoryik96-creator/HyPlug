package documents

// Reference files (1.158.0): a referee's letter, form or email, recorded as a
// reference check (the notes module writes its note) and kept on the
// candidate's CV and files. It is never a CV: it is not read for details, not
// counted among the CVs a candidate may keep, not offered to CV pickers,
// formatting, matching, search by meaning or Lead finder, and its words are
// not searched (cv_search leaves it out). Only those who may read sensitive
// notes see it: the database refuses it to anyone else (00270), as it does
// the note.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// SourceReference is a reference file's source.
const SourceReference = string(api.DocumentSourceReference)

// IsCV reports whether a document of this source is a CV (one the candidate
// sent, or one the app formatted): a reference file is not.
func IsCV(source string) bool { return source != SourceReference }

// notACV is the answer to using a reference file as a CV.
func notACV() error {
	return apperr.New(api.ErrorCodeDOCUMENTNOTACV,
		"This is a reference file (a referee's letter or form kept with a reference check), not a CV.")
}

// PrepareReference checks a reference file is a kind taken, and reads it if
// it is read here (text, RTF, ODT; read is nil for others): call it before
// the transaction, so none is held while the file is sniffed or parsed, and
// pass what it returns to AddReference.
func (m *Module) PrepareReference(fileName string, data []byte) (contentType string, read *api.DocumentTextExtractedJob, err error) {
	contentType, ok := DetectContentType(fileName, data)
	if !ok {
		return "", nil, apperr.New(api.ErrorCodeUNSUPPORTEDMEDIATYPE, "Upload "+filekind.Accepted+".")
	}
	read, err = readFirst(contentType, data)
	return contentType, read, err
}

// AddReference stores a reference file prepared by PrepareReference for a
// candidate and queues reading its text if it was not read (to show it; it
// is never read for details), in the caller's transaction. The caller checks
// the person may (row-level security refuses it to anyone who may not read
// sensitive notes). It returns the document's id and its file name as kept;
// undo removes the stored file: call it if the transaction rolls back.
func (m *Module) AddReference(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, fileName, contentType string, read *api.DocumentTextExtractedJob, data []byte) (documentID, keptName string, undo func(), err error) {
	doc, key, err := m.service.addRead(ctx, tx, tenantID, actorID, candidateID, SourceReference, fileName, contentType, read, data, nil, nil)
	undo = func() {
		if key != "" {
			_ = m.service.files.Delete(key)
		}
	}
	return doc.ID, doc.FileName, undo, err
}

// VisibleReferences reports which of these reference files are on CV and
// files for the transaction's user (not deleted, not in the Bin), in the
// caller's transaction.
func (m *Module) VisibleReferences(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error) {
	out := map[string]bool{}
	if len(ids) == 0 {
		return out, nil
	}
	found, err := store.New(tx).VisibleReferenceFiles(ctx, ids)
	for _, id := range found {
		out[id] = true
	}
	return out, err
}

// RemoveReference deletes a reference file with its reference check, in the
// caller's transaction: on CV and files or in the Bin (it is taken out of
// the Bin, so it can never come back without its check; one already deleted
// is nothing to do). after removes its stored files: call it once the
// transaction is committed.
func (m *Module) RemoveReference(ctx context.Context, tx pgx.Tx, documentID string) (after func(), err error) {
	var keys []string
	err = withBinnedDocuments(ctx, tx, func() error {
		var err error
		if keys, err = m.service.deleteReference(ctx, tx, documentID); database.IsNoRows(err) {
			return nil // seeing the Bin ends here, as it does on success
		}
		return err
	})
	if err != nil || keys == nil {
		return func() {}, err
	}
	if m.service.bin != nil {
		if err := m.service.bin.ForgetDocument(ctx, tx, documentID); err != nil {
			return func() {}, err
		}
	}
	return func() { m.service.removeFiles(ctx, documentID, keys) }, nil
}

// deleteReference deletes a reference file's row and records it (ids only:
// a referee's file name may say who they are), returning its stored files.
func (s *Service) deleteReference(ctx context.Context, tx pgx.Tx, id string) ([]string, error) {
	gone, err := store.New(tx).DeleteReferenceFile(ctx, id)
	if err != nil {
		return nil, err
	}
	keys := []string{gone.StorageKey}
	if gone.PdfKey != nil {
		keys = append(keys, *gone.PdfKey)
	}
	return keys, audit.Record(ctx, tx, audit.Entry{Action: "document.deleted", EntityType: "document", EntityID: id,
		Changes: map[string]any{"candidateId": gone.CandidateID, "source": SourceReference}})
}

// removeFiles removes a deleted document's stored files (a file that cannot
// be removed is logged, not an error: nothing refers to it any more).
func (s *Service) removeFiles(ctx context.Context, id string, keys []string) {
	for _, k := range keys {
		if err := s.files.Delete(k); err != nil {
			logx.From(ctx).Warn("a deleted document's file could not be removed", "document_id", id, "error", err)
		}
	}
}
