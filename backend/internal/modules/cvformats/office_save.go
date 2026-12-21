package cvformats

// Saving what the Word-like editor sends back when the last person editing
// closes a CV: in place of the document it was opened from (that one to the
// Bin), a blind CV only when it does not show the candidate. An edit not
// saved is kept (office_edit.kept_docx), never let go, and opens the next
// time in its place. While its file is fetched and saved the edit is
// "saving": a new edit of the CV waits for it (the editor takes an edit's key
// once).

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// officeMaxBytes bounds the file fetched back from the editor (and kept).
const officeMaxBytes = 50 << 20

// Why an edit was not saved, for the recruiter (office_edit.message).
const (
	officeGone      = "The CV was deleted or replaced while it was edited, so the edit was not saved (it is kept): restore the CV from the Bin and open it again to save it."
	officeNoFile    = "The Word editor's file could not be fetched, so the edit was not saved: tell your administrator (the editor keeps a backup copy of it)."
	officeEditorErr = "The editor had trouble saving the edit, so it was not saved (it is kept): open the CV again, check it and close it to save."
	officeNoCand    = "The candidate is gone, so the edit was not saved."
	officeStillKept = "Your earlier edit is still not saved: open the CV again, fix it and close it to save."
	officeNotRead   = "The edited file could not be read as a Word file, so it was not saved (it is kept): open the CV again to check it."
	officeServerErr = "The edit could not be saved (a problem on the server), so it is kept: open the CV again and close it to save."
	// officeTheirsNoRoom: a CV the candidate sent, tagged formatted, goes back
	// among their own when its edit takes its place, and does not fit there.
	officeTheirsNoRoom = "This CV is one the candidate sent, tagged formatted: it goes back among their own CVs when your edit takes its place, and they have no room there. " +
		"Move one of their CVs or files to the Bin, then open this CV again and close it to save (your edit is kept)."
	// officeBackTheirs: a CV the candidate sent went back among their own
	// (another edit took its place) before this edit's answer came.
	officeBackTheirs = "Another edit was saved in place of this CV, which went back among the candidate's own CVs, so this edit was not saved (it is kept): tag that CV formatted again and open it to save it."
)

// saveOfficeEdit saves (or, keepOnly, keeps to check) the file the editor
// sent for the edit c names.
func (s *Service) saveOfficeEdit(ctx context.Context, c officeClaims, cb officeCallback, keepOnly bool) error {
	switch dup, err := s.startSaving(ctx, c); {
	case err != nil:
		return err
	case dup:
		return nil
	}
	data, err := s.fetchOfficeFile(ctx, cb.URL)
	if err != nil {
		logx.From(ctx).Warn("office file not fetched", "document_id", c.Document, "error", err)
		octx, done := outcomeCtx(ctx)
		defer done()
		if err := s.endOfficeEdit(octx, c, string(api.OfficeEditStateFailed), officeNoFile); err != nil {
			return err
		}
		return errOfficeKeep // the editor keeps it: nothing here to keep
	}
	return s.saveOfficeData(ctx, c, cb, data, keepOnly, false)
}

// saveOfficeData saves (or, keepOnly, keeps to check) an edit's file, once
// it is marked as being saved (startSaving); again: it is the edit kept from
// before, closed unchanged.
func (s *Service) saveOfficeData(ctx context.Context, c officeClaims, cb officeCallback, data []byte, keepOnly, again bool) error {
	var undo func()
	err := database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		undo = nil
		var err error
		undo, err = s.saveOfficeFile(ctx, tx, c, cb, data, keepOnly, again)
		return err
	})
	if err == nil {
		return nil
	}
	if undo != nil {
		undo() // the stored file of a save rolled back
	}
	if errors.Is(err, errOfficeKeep) {
		return err
	}
	logx.From(ctx).Error("office edit not saved", "document_id", c.Document, "error", err)
	octx, done := outcomeCtx(ctx)
	defer done()
	return s.keepOfficeFile(octx, c, cb, data, again, string(api.OfficeEditStateFailed), officeServerErr, "error")
}

// officeOutcomeTimeout is the time given to record how a save ended (kept,
// or failed), apart from the save's own limit: a save that ran out of time
// is still recorded, so its edit is kept and the CV is not left "saving".
const officeOutcomeTimeout = 30 * time.Second

// outcomeCtx is a context for recording a save's outcome: it keeps ctx's
// values (the log fields) but not its deadline or cancellation.
func outcomeCtx(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), officeOutcomeTimeout)
}

// startSaving marks the current edit as being saved (a new edit waits for
// it), and tells an answer already saved (dup).
func (s *Service) startSaving(ctx context.Context, c officeClaims) (dup bool, err error) {
	err = database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		q := store.New(tx)
		edit, err := q.LockOfficeEdit(ctx, c.Document)
		if database.IsNoRows(err) {
			return errOfficeKeep // never opened here: nothing to save it in place of
		}
		if err != nil {
			return err
		}
		if savedAlready(edit, c.Key) {
			dup = true // said again: saved already
			return nil
		}
		if edit.DocKey == c.Key && edit.State == officeStateOpen {
			return setOfficeEdit(ctx, q, c.Document, officeStateSaving, nil, "")
		}
		return nil
	})
	return dup, err
}

// saveOfficeFile saves data in place of the document (one HyPlug made or one
// uploaded alike), or keeps it with why not; undo removes a stored file when
// the transaction rolls back. again: data is the edit kept from before.
func (s *Service) saveOfficeFile(ctx context.Context, tx pgx.Tx, c officeClaims, cb officeCallback, data []byte, keepOnly, again bool) (func(), error) {
	q := store.New(tx)
	edit, err := q.LockOfficeEdit(ctx, c.Document)
	if database.IsNoRows(err) {
		return nil, errOfficeKeep // deleted for good meanwhile, with its CV
	}
	if err != nil {
		return nil, err
	}
	if savedAlready(edit, c.Key) {
		return func() {}, nil // said again: saved already (nothing to undo)
	}
	editor, err := s.changedBy(ctx, tx, cb, edit, again)
	if err != nil {
		return nil, err
	}
	notSaved := func(state, message, why string) (func(), error) {
		return nil, keepOfficeIn(ctx, tx, q, c, edit, data, editor, state, message, why)
	}
	if keepOnly {
		return notSaved(string(api.OfficeEditStateFailed), officeEditorErr, "editor")
	}
	target, f, err := s.currentOfficeFile(ctx, tx, q, c.Document, c.Key, edit.CandidateID)
	if isGone(err) {
		return notSaved(string(api.OfficeEditStateFailed), officeGone, "gone")
	}
	if replacedSince(err) { // back among the candidate's own CVs: no longer formatted
		return notSaved(string(api.OfficeEditStateFailed), officeBackTheirs, "not formatted")
	}
	if err != nil {
		return nil, err
	}
	p := authz.System(c.Tenant)
	cand, err := s.deps.Candidates.ForCV(ctx, tx, p, f.CandidateID)
	if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
		return notSaved(string(api.OfficeEditStateFailed), officeNoCand, "candidate")
	}
	if err != nil {
		return nil, err
	}
	if f.made.Blind {
		leaks, err := LeaksOf(data, cand)
		if err != nil {
			return notSaved(string(api.OfficeEditStateRefused), officeNotRead, "unreadable")
		}
		if len(leaks) > 0 { // never saved
			why := "This blind CV would show the candidate's " + strings.Join(leaks, " and ") + ": open it again (your edit is kept), take it out and close it to save."
			if again {
				why = officeStillKept
			}
			return notSaved(string(api.OfficeEditStateRefused), why, "identity")
		}
	}
	changes := map[string]any{"blind": f.made.Blind, "in": "office", "editedBy": editor, "replaced": target}
	if f.uploaded {
		changes["uploaded"] = true // one the agency uploaded: saved in its place too
	}
	if target != c.Document {
		changes["openedAs"] = c.Document // replaced while this edit was open: saved over what it is now
	}
	docID, undo, err := s.replaceInPlace(ctx, tx, c.Tenant, editor, f, target, data)
	if e, ok := apperr.As(err); ok && (e.Code == api.ErrorCodeDOCUMENTLIMIT || e.Code == api.ErrorCodeFILELIMIT) {
		return notSaved(string(api.OfficeEditStateFailed), officeTheirsNoRoom, "no room") // nothing changed
	}
	if isGone(err) { // binned or deleted by another save meanwhile: nothing changed
		return notSaved(string(api.OfficeEditStateFailed), officeGone, "gone")
	}
	if err != nil {
		return undo, err
	}
	if err := q.RecordFormattedCv(ctx, store.RecordFormattedCvParams{
		DocumentID: docID, CandidateID: f.CandidateID, Blind: f.made.Blind, IncludeSalary: f.made.IncludeSalary, FromUpload: f.uploaded || f.made.FromUpload,
	}); err != nil {
		return undo, err
	}
	if edit.DocKey == c.Key {
		savedKey := &c.Key // the editor's same answer again is saved once
		if again {
			savedKey = nil // a kept edit, closed unchanged: a later answer for this key (someone who joined it) is still saved
		}
		if err := q.OfficeEditSaved(ctx, store.OfficeEditSavedParams{DocumentID: c.Document, SavedDocumentID: &docID, DocKey: savedKey}); err != nil {
			return undo, err
		}
	} else if err := q.OfficeLateEditSaved(ctx, store.OfficeLateEditSavedParams{DocumentID: c.Document, SavedDocumentID: &docID, DocKey: &c.Key}); err != nil {
		// A late answer for an edit that has ended (the CV opened again since):
		// saved once (its key kept: the editor says it again when unsure it was
		// heard), and told as that edit's outcome when it is the one before the
		// current (last_*), never as the current edit's, which goes on as it is.
		return undo, err
	}
	logx.From(ctx).Info("cv edited in the office editor", "document_id", docID, "from", target, "uploaded", f.uploaded)
	changes["documentId"] = docID
	return undo, audit.Record(ctx, tx, audit.Entry{Action: "cv.edited", EntityType: "candidate", EntityID: f.CandidateID, Changes: changes})
}

// replaceInPlace saves data in place of the formatted CV target, in a
// savepoint of tx: when it does not fit (a CV the candidate sent, going back
// among their own: DOCUMENT_LIMIT or FILE_LIMIT), or another save binned it
// meanwhile (NOT_FOUND), nothing is changed, and the transaction goes on to
// keep the edit.
func (s *Service) replaceInPlace(ctx context.Context, tx pgx.Tx, tenantID, editor string, f officeFile, target string, data []byte) (string, func(), error) {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return "", nil, err
	}
	// A CV Studio run of the replaced CV no longer says what the CV does.
	// Unlinked before the document is replaced: every save and a rename lock
	// the page editor's copy before the document (edit.go, rename.go).
	if err := store.New(sp).UnlinkStudioCv(ctx, &target); err != nil {
		return "", nil, err
	}
	docID, undo, err := s.deps.Documents.ReplaceFormatted(ctx, sp, tenantID, editor, f.CandidateID, target, f.FileName, data)
	if err == nil {
		return docID, undo, sp.Commit(ctx)
	}
	if e, ok := apperr.As(err); isGone(err) || (ok && (e.Code == api.ErrorCodeDOCUMENTLIMIT || e.Code == api.ErrorCodeFILELIMIT)) {
		if undo != nil {
			undo()
		}
		if rbErr := sp.Rollback(ctx); rbErr != nil {
			return "", nil, rbErr
		}
		return "", nil, err
	}
	return docID, undo, err
}

// isGone tells a CV deleted, or in the Bin.
func isGone(err error) bool {
	e, ok := apperr.As(err)
	return database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND)
}

// replacedSince tells why a formatted CV no longer opens that its edits may
// have gone elsewhere: in the Bin (replaced), or no longer formatted (a CV
// the candidate sent, back among their own once its edit took its place).
func replacedSince(err error) bool {
	e, ok := apperr.As(err)
	return isGone(err) || (ok && e.Code == api.ErrorCodeOFFICENOTEDITABLE)
}

// currentOfficeFile is the formatted CV an answer for the edit key of
// documentID is saved in place of: that one, or, when that same edit's
// earlier answer replaced it (a kept edit saved, then the changes of someone
// who joined it), what it was saved as, so their changes are never stranded
// on the one replaced. Replaced by another edit, it is not saved over that
// one's changes: documentID's own error (the edit is kept).
func (s *Service) currentOfficeFile(ctx context.Context, tx pgx.Tx, q *store.Queries, documentID, key, candidateID string) (string, officeFile, error) {
	f, first := s.officeEditable(ctx, tx, documentID)
	if first == nil || !replacedSince(first) {
		return documentID, f, first
	}
	as, err := q.OfficeEditSavedAs(ctx, store.OfficeEditSavedAsParams{DocumentID: documentID, DocKey: key})
	if database.IsNoRows(err) || (err == nil && as == "") {
		return "", officeFile{}, first
	}
	if err != nil {
		return "", officeFile{}, err
	}
	g, err := s.officeEditable(ctx, tx, as)
	switch {
	case err == nil && g.CandidateID == candidateID:
		return as, g, nil
	case err == nil || replacedSince(err):
		return "", officeFile{}, first // replaced in turn by another edit: kept
	}
	return "", officeFile{}, err
}

// savedAlready tells an answer for key that was saved already: the current
// edit's (saved_key), or a late one for an edit that had ended (last_saved_key).
func savedAlready(edit store.LockOfficeEditRow, key string) bool {
	return (edit.SavedKey != nil && *edit.SavedKey == key) || (edit.LastSavedKey != nil && *edit.LastSavedKey == key)
}

// changedBy is who made the changes in data: for an edit kept from before
// (again), the person whose changes were kept; else officeEditor.
func (s *Service) changedBy(ctx context.Context, tx pgx.Tx, cb officeCallback, edit store.LockOfficeEditRow, again bool) (string, error) {
	if again && edit.KeptBy != nil {
		return *edit.KeptBy, nil
	}
	return s.officeEditor(ctx, tx, cb, edit.OpenedBy)
}

// officeEditor is who edited it: the last person to change it, as the
// editor says (one of the company's people), else the last to open it.
func (s *Service) officeEditor(ctx context.Context, tx pgx.Tx, cb officeCallback, openedBy string) (string, error) {
	if len(cb.Users) == 0 || cb.Users[0] == "" || cb.Users[0] == openedBy {
		return openedBy, nil
	}
	names, err := s.deps.Users.UserNames(ctx, tx, cb.Users[:1])
	if err != nil {
		return "", err
	}
	if _, ok := names[cb.Users[0]]; ok {
		return cb.Users[0], nil
	}
	return openedBy, nil
}

// keepOfficeIn keeps an edit not saved, made by editor, with why (why: a
// word for the audit log). It is shown as the outcome of the current edit
// only, while that has not ended: a late answer never turns an edit saved
// into one that failed.
func keepOfficeIn(ctx context.Context, tx pgx.Tx, q *store.Queries, c officeClaims, edit store.LockOfficeEditRow, data []byte, editor, state, message, why string) error {
	if err := q.KeepOfficeEdit(ctx, store.KeepOfficeEditParams{DocumentID: c.Document, KeptDocx: data, KeptBy: &editor}); err != nil {
		return err
	}
	// The current edit's outcome; also when an earlier answer of it was saved
	// (someone who joined it): this one was not, and its browser is told so.
	if edit.DocKey == c.Key && (edit.State == officeStateOpen || edit.State == officeStateSaving || edit.State == string(api.OfficeEditStateSaved)) {
		if err := setOfficeEdit(ctx, q, c.Document, state, nil, message); err != nil {
			return err
		}
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "cv.office_not_saved", EntityType: "candidate", EntityID: edit.CandidateID, Changes: map[string]any{
		"documentId": c.Document, "why": why,
	}})
}

// keepOfficeFile keeps an edit whose save failed, in a transaction of its own.
func (s *Service) keepOfficeFile(ctx context.Context, c officeClaims, cb officeCallback, data []byte, again bool, state, message, why string) error {
	err := database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		q := store.New(tx)
		edit, err := q.LockOfficeEdit(ctx, c.Document)
		if database.IsNoRows(err) {
			return errOfficeKeep
		}
		if err != nil {
			return err
		}
		editor, err := s.changedBy(ctx, tx, cb, edit, again)
		if err != nil {
			return err
		}
		return keepOfficeIn(ctx, tx, q, c, edit, data, editor, state, message, why)
	})
	if err != nil && !errors.Is(err, errOfficeKeep) {
		logx.From(ctx).Error("office edit not kept", "document_id", c.Document, "error", err)
		return errOfficeKeep // the editor keeps it, then
	}
	return err
}

// fetchOfficeFile fetches the edited file from the editor, at the address
// this API reaches it on (HP_OFFICE_URL): only the path and signature of the
// link it sent are taken, so no other address is ever fetched. Its errors
// never carry the link (a signed one, to the CV).
func (s *Service) fetchOfficeFile(ctx context.Context, link string) ([]byte, error) {
	u, err := url.Parse(link)
	if err != nil {
		return nil, errors.New("the editor's link could not be read")
	}
	escaped := u.EscapedPath()
	i := strings.Index(escaped, "/cache/files/")
	if i < 0 || path.Clean(u.Path) != u.Path || !strings.Contains(u.Path, "/cache/files/") {
		return nil, errors.New("the editor's link is not to one of its files")
	}
	target := s.office.cfg.URL + escaped[i:]
	if u.RawQuery != "" {
		target += "?" + u.RawQuery
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, errors.New("the editor's link could not be read")
	}
	res, err := s.office.client.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err // without the link
		}
		return nil, fmt.Errorf("the editor could not be reached: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the editor answered %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, officeMaxBytes+1))
	if err != nil {
		return nil, errors.New("the edited file could not be read from the editor")
	}
	if len(data) > officeMaxBytes {
		return nil, errors.New("the edited file is too large")
	}
	if !isDocx(data) {
		return nil, errors.New("the edited file is not a Word file")
	}
	return data, nil
}
