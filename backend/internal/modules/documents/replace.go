package documents

// Saving an edited formatted CV in place of the one it was made from (CV
// Studio's page editor, the Word-like editor): the new one takes its slot,
// and its main-CV mark. The one replaced goes to the Bin, unless it is a CV
// the candidate sent, tagged formatted (first_source): that one is theirs to
// keep, never purged from the Bin, so it goes back among their own CVs, and
// the edit takes its formatted slot (1.248.0).

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ReplaceFormatted saves an edited formatted CV in place of replaceID, in
// the caller's transaction. A CV the candidate sent, tagged formatted, goes
// back among their own CVs: with no room there (DOCUMENT_LIMIT) or for one
// more file (FILE_LIMIT), nothing is changed. undo removes the stored file;
// call it if the transaction rolls back.
func (m *Module) ReplaceFormatted(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, replaceID, fileName string, data []byte) (documentID string, undo func(), err error) {
	none := func() {}
	q := store.New(tx)
	was, err := q.GetDocument(ctx, replaceID)
	if database.IsNoRows(err) || (err == nil && was.BinnedAt != nil) {
		return "", none, apperr.NotFound("active document")
	}
	if err != nil {
		return "", none, err
	}
	if theirs := was.FirstSource != nil && *was.FirstSource != "formatted"; theirs {
		// Both checked before anything changes: a caller keeps the edit when either fails.
		if err := checkFileRoom(ctx, tx, candidateID, 0); err != nil {
			return "", none, err
		}
		if _, err := m.service.retag(ctx, tx, tenantID, was, *was.FirstSource); err != nil {
			return "", none, err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "document.tagged", EntityType: "document", EntityID: was.ID, Changes: map[string]any{
			"candidateId": was.CandidateID, "fileName": was.FileName,
			"source": map[string]any{"from": was.Source, "to": *was.FirstSource}, "why": "edited",
		}}); err != nil {
			return "", none, err
		}
		return m.AddFormatted(ctx, tx, tenantID, actorID, candidateID, fileName, data, nil)
	}
	if err := m.service.binReplaced(ctx, tx, tenantID, actorID, []string{replaceID}); err != nil {
		return "", none, err
	}
	documentID, undo, err = m.AddFormatted(ctx, tx, tenantID, actorID, candidateID, fileName, data, nil)
	if err != nil || !was.IsMain {
		return documentID, undo, err
	}
	// The main CV stays the main CV (the Bin took the mark off the one replaced,
	// and the only one of their own had it meanwhile).
	if err := q.ClearMainDocument(ctx, candidateID); err != nil {
		return documentID, undo, err
	}
	if _, err := q.SetMainDocument(ctx, store.SetMainDocumentParams{ID: documentID, Auto: was.MainAuto}); err != nil {
		return documentID, undo, err
	}
	return documentID, undo, nil
}

// CleanFormatted is ReplaceFormatted for a formatted CV HyPlug made again by
// itself, without the contact details it showed. The new one keeps the place
// the old one had among the candidate's CVs: no one made it now, so it is not
// their newest, offered before one a recruiter made since.
func (m *Module) CleanFormatted(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, replaceID, fileName string, data []byte) (documentID string, undo func(), err error) {
	q := store.New(tx)
	was, err := q.GetDocument(ctx, replaceID)
	if err != nil && !database.IsNoRows(err) {
		return "", func() {}, err
	}
	if documentID, undo, err = m.ReplaceFormatted(ctx, tx, tenantID, actorID, candidateID, replaceID, fileName, data); err != nil {
		return documentID, undo, err // not there, among others
	}
	return documentID, undo, q.SetDocumentMadeAt(ctx, store.SetDocumentMadeAtParams{ID: documentID, CreatedAt: was.CreatedAt})
}
