package cvformats

// The Word-like editor's calls to this API, inside the server's network (the
// site does not serve /internal/): the file it opens, and what it says about
// the document, ending with the edited file when the last person editing
// closes it. Each link carries a token of HyPlug's own naming the company, the
// document and the edit's key; each call back is signed by the editor
// (office_token.go). An edit not saved (a blind CV showing the candidate) is
// kept here, and is what the editor opens the next time, to fix and save.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// officeMaxBytes bounds the file fetched back from the editor.
const officeMaxBytes = 50 << 20

const docxType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

// Why an edit was not saved, for the recruiter (office_edit.message).
const (
	officeGone      = "The CV was deleted or replaced while it was edited, so the edit was not saved (it is kept): restore the CV from the Bin and open it again to save it."
	officeNoFile    = "The Word editor's file could not be fetched, so the edit was not saved: tell your administrator (the editor keeps a backup copy of it)."
	officeEditorErr = "The editor could not save the edit: open the CV again to check it."
	officeNoCand    = "The candidate is gone, so the edit was not saved."
	officeStillKept = "Your earlier edit is still not saved: open the CV again, fix it and close it to save."
)

// OfficeHandler serves the editor's calls (404 when the editor is off):
// GET /internal/office/file and POST /internal/office/callback.
func (m *Module) OfficeHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+officeFilePath, m.svc.serveOfficeFile)
	mux.HandleFunc("POST "+officeCallbackPath, m.svc.officeCallback)
	return mux
}

// serveOfficeFile gives the editor the document its token names.
func (s *Service) serveOfficeFile(w http.ResponseWriter, r *http.Request) {
	if !s.office.cfg.Enabled() {
		http.NotFound(w, r)
		return
	}
	ctx := r.Context()
	c, err := readOffice(s.office.cfg.JWTSecret, audOfficeFile, r.URL.Query().Get("t"), s.office.now())
	if err != nil {
		logx.From(ctx).Info("office file refused", "error", err)
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	var data []byte
	err = database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		f, err := s.officeEditable(ctx, tx, c.Document)
		if err != nil {
			return err
		}
		data = f.Data
		kept, err := store.New(tx).KeptOfficeEdit(ctx, c.Document) // an edit not saved, to fix
		if err == nil {
			data = kept
		}
		if database.IsNoRows(err) {
			return nil
		}
		return err
	})
	if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && (e.Code == api.ErrorCodeNOTFOUND || e.Code == api.ErrorCodeOFFICENOTEDITABLE)) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		logx.From(ctx).Error("office file", "document_id", c.Document, "error", err)
		http.Error(w, "error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", docxType)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(data)
}

// errOfficeKeep: the edit could not be had or kept here; the editor is told
// (error 1) and keeps it itself.
var errOfficeKeep = errors.New("edit kept in the editor")

// officeCallback is the editor saying how a document's edit goes.
func (s *Service) officeCallback(w http.ResponseWriter, r *http.Request) {
	if !s.office.cfg.Enabled() {
		http.NotFound(w, r)
		return
	}
	ctx := r.Context()
	reply := func(code int) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"error":%d}`, code)
	}
	secret := s.office.cfg.JWTSecret
	c, err := readOffice(secret, audOfficeCallback, r.URL.Query().Get("t"), s.office.now())
	if err != nil {
		logx.From(ctx).Info("office callback refused", "error", err)
		w.WriteHeader(http.StatusForbidden)
		reply(1)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		reply(1)
		return
	}
	cb, err := callbackFrom(secret, body, r.Header.Get("Authorization"))
	if err == nil && cb.Key != c.Key {
		err = errors.New("the call back names another edit")
	}
	if err != nil {
		logx.From(ctx).Info("office callback refused", "document_id", c.Document, "error", err)
		w.WriteHeader(http.StatusForbidden)
		reply(1)
		return
	}
	switch err := s.officeDone(ctx, c, cb); {
	case errors.Is(err, errOfficeKeep):
		reply(1)
	case err != nil:
		logx.From(ctx).Error("office callback", "document_id", c.Document, "status", cb.Status, "error", err)
		w.WriteHeader(http.StatusInternalServerError)
		reply(1)
	default:
		reply(0)
	}
}

// officeDone records what the editor says about the document's edit.
func (s *Service) officeDone(ctx context.Context, c officeClaims, cb officeCallback) error {
	switch cb.Status {
	case officeReadyToSave:
		return s.saveOfficeEdit(ctx, c, cb.URL)
	case officeClosedAsWas:
		return s.closedAsWas(ctx, c)
	case officeSaveFailed:
		return s.markOfficeEdit(ctx, c, string(api.OfficeEditStateFailed), officeEditorErr)
	default: // editing, or a save asked for while it is open (not offered): saved when closed
		return nil
	}
}

// closedAsWas: closed without a change. An edit kept from before is still
// not saved, and says so.
func (s *Service) closedAsWas(ctx context.Context, c officeClaims) error {
	return database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		q := store.New(tx)
		edit, err := q.LockOfficeEdit(ctx, c.Document)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if edit.Kept {
			return setOfficeEdit(ctx, q, c.Document, string(api.OfficeEditStateRefused), nil, officeStillKept)
		}
		return setOfficeEdit(ctx, q, c.Document, string(api.OfficeEditStateUnchanged), nil, "")
	})
}

// markOfficeEdit records an edit's end without a saved file.
func (s *Service) markOfficeEdit(ctx context.Context, c officeClaims, state, message string) error {
	return database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		return setOfficeEdit(ctx, store.New(tx), c.Document, state, nil, message)
	})
}

func setOfficeEdit(ctx context.Context, q *store.Queries, documentID, state string, savedID *string, message string) error {
	var msg *string
	if message != "" {
		message = clip(message, 500)
		msg = &message
	}
	return q.SetOfficeEdit(ctx, store.SetOfficeEditParams{DocumentID: documentID, State: state, SavedDocumentID: savedID, Message: msg})
}

// saveOfficeEdit saves the edited file in place of the document it was
// opened from (that one to the Bin); a blind CV only when it does not show
// the candidate. One not saved is kept, to open again in its place.
func (s *Service) saveOfficeEdit(ctx context.Context, c officeClaims, fileURL string) error {
	data, err := s.fetchOfficeFile(ctx, fileURL)
	if err != nil {
		logx.From(ctx).Warn("office file not fetched", "document_id", c.Document, "error", err)
		if err := s.markOfficeEdit(ctx, c, string(api.OfficeEditStateFailed), officeNoFile); err != nil {
			return err
		}
		return errOfficeKeep
	}
	keep := false
	err = database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		keep = false
		q := store.New(tx)
		edit, err := q.LockOfficeEdit(ctx, c.Document)
		if database.IsNoRows(err) {
			keep = true // never opened here: nothing to save it in place of
			return nil
		}
		if err != nil {
			return err
		}
		if edit.State == string(api.OfficeEditStateSaved) && edit.DocKey == c.Key {
			return nil // said again: saved already
		}
		notSaved := func(state, message string) error {
			if err := q.KeepOfficeEdit(ctx, store.KeepOfficeEditParams{DocumentID: c.Document, KeptDocx: data}); err != nil {
				return err
			}
			return setOfficeEdit(ctx, q, c.Document, state, nil, message)
		}
		f, err := s.officeEditable(ctx, tx, c.Document)
		if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
			return notSaved(string(api.OfficeEditStateFailed), officeGone)
		}
		if err != nil {
			return err
		}
		p := authz.System(c.Tenant)
		cand, err := s.deps.Candidates.ForCV(ctx, tx, p, f.CandidateID)
		if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
			return notSaved(string(api.OfficeEditStateFailed), officeNoCand)
		}
		if err != nil {
			return err
		}
		if f.made.Blind {
			leaks, err := Leaks(data, IdentityOf(cand))
			if err != nil {
				return notSaved(string(api.OfficeEditStateRefused), "The edited file could not be read as a Word file, so it was not saved: open it again to check it.")
			}
			if len(leaks) > 0 { // never saved
				return notSaved(string(api.OfficeEditStateRefused),
					"This blind CV would show the candidate's "+strings.Join(leaks, " and ")+": open it again (your edit is kept), take it out and close it to save.")
			}
		}
		docID, undo, err := s.deps.Documents.ReplaceFormatted(ctx, tx, c.Tenant, edit.OpenedBy, f.CandidateID, c.Document, f.FileName, data)
		if err != nil {
			undo()
			return err
		}
		if err := q.RecordFormattedCv(ctx, store.RecordFormattedCvParams{
			DocumentID: docID, CandidateID: f.CandidateID, Blind: f.made.Blind, IncludeSalary: f.made.IncludeSalary,
		}); err != nil {
			undo()
			return err
		}
		if err := setOfficeEdit(ctx, q, c.Document, string(api.OfficeEditStateSaved), &docID, ""); err != nil {
			undo()
			return err
		}
		if err := q.KeepOfficeEdit(ctx, store.KeepOfficeEditParams{DocumentID: c.Document}); err != nil { // saved: none kept
			undo()
			return err
		}
		logx.From(ctx).Info("cv edited in the office editor", "document_id", docID, "replaced", c.Document)
		return audit.Record(ctx, tx, audit.Entry{Action: "cv.edited", EntityType: "candidate", EntityID: f.CandidateID, Changes: map[string]any{
			"documentId": docID, "replaced": c.Document, "blind": f.made.Blind, "in": "office", "editedBy": edit.OpenedBy,
		}})
	})
	if err == nil && keep {
		return errOfficeKeep
	}
	return err
}

// fetchOfficeFile fetches the edited file from the editor, at the address
// this API reaches it on (HP_OFFICE_URL): only the path and signature of the
// link it sent are taken, so no other address is ever fetched.
func (s *Service) fetchOfficeFile(ctx context.Context, link string) ([]byte, error) {
	u, err := url.Parse(link)
	if err != nil {
		return nil, fmt.Errorf("the editor's link: %w", err)
	}
	i := strings.Index(u.Path, "/cache/files/")
	if i < 0 || path.Clean(u.Path) != u.Path {
		return nil, errors.New("the editor's link is not to one of its files")
	}
	target := s.office.cfg.URL + u.EscapedPath()[strings.Index(u.EscapedPath(), "/cache/files/"):]
	if u.RawQuery != "" {
		target += "?" + u.RawQuery
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	res, err := s.office.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the editor answered %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, officeMaxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > officeMaxBytes {
		return nil, errors.New("the edited file is too large")
	}
	if !isDocx(data) {
		return nil, errors.New("the edited file is not a Word file")
	}
	return data, nil
}
