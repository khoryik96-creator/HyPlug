package cvformats

// The Word-like editor's calls to this API, inside the server's network (the
// site does not serve /internal/): the file it opens, and what it says about
// the document, ending with the edited file when the last person editing
// closes it. Each link carries a token of HyPlug's own naming the company, the
// document and the edit's key; each call back is signed by the editor
// (office_token.go). Saving the file is office_save.go.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const docxType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

// OfficeHandler serves the editor's calls (404 when the editor is off):
// GET /internal/office/file and POST /internal/office/callback.
func (m *Module) OfficeHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+officeFilePath, m.svc.serveOfficeFile)
	mux.HandleFunc("POST "+officeCallbackPath, m.svc.officeCallback)
	return mux
}

// serveOfficeFile gives the editor the document its token names: an edit
// kept from before (not saved), else the document; its About Him / Her box as
// the editor can work with it (office_box.go).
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
		kept, err := store.New(tx).KeptOfficeEdit(ctx, c.Document)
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
	_, _ = w.Write(forEditor(data))
}

// officeSaveTimeout bounds what the editor's call starts (fetching and saving
// the edited file, or keeping it): well within officeStaleAfter.
const officeSaveTimeout = 5 * time.Minute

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
	now := s.office.now()
	c, err := readOffice(secret, audOfficeCallback, r.URL.Query().Get("t"), now)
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
	cb, err := callbackFrom(secret, body, r.Header.Get("Authorization"), now)
	if err == nil && cb.Key != c.Key {
		err = errors.New("the call back names another edit")
	}
	if err != nil {
		logx.From(ctx).Info("office callback refused", "document_id", c.Document, "error", err)
		w.WriteHeader(http.StatusForbidden)
		reply(1)
		return
	}
	// The save is not given up with the editor's call (it may stop waiting):
	// it runs to its end, or its own time limit, keeping the edit when it fails.
	saveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), officeSaveTimeout)
	defer cancel()
	switch err := s.officeDone(saveCtx, c, cb); {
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

// officeDone records what the editor says about an edit. Only what it says
// about the document's current edit (its key) changes how that edit is
// shown; an edited file is never let go unsaved and unkept, whichever edit
// it is from.
func (s *Service) officeDone(ctx context.Context, c officeClaims, cb officeCallback) error {
	switch cb.Status {
	case officeReadyToSave:
		return s.saveOfficeEdit(ctx, c, cb, false)
	case officeSaveFailed:
		if cb.URL != "" { // the editor's own copy, which it may then let go: kept, to check
			return s.saveOfficeEdit(ctx, c, cb, true)
		}
		return s.endOfficeEdit(ctx, c, string(api.OfficeEditStateFailed), officeEditorErr)
	case officeClosedAsWas:
		return s.closedAsWas(ctx, c, cb)
	default: // editing, or a save asked for while it is open (not offered): saved when closed
		return nil
	}
}

const officeStateOpen = "open"

// closedAsWas records the current edit closed with no change. When what was
// open is an edit kept from before (not saved: the editor's or the server's
// trouble, a blind CV showing the candidate), and the person whose changes
// they are opened this edit, it is saved now,
// checked again as any edit is: closing it is how its message tells them to
// save it. Opened by others only (to read the CV, say), it stays kept: no
// one saves, nor is named as the editor of, changes they did not make.
func (s *Service) closedAsWas(ctx context.Context, c officeClaims, cb officeCallback) error {
	var kept []byte
	err := database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		q := store.New(tx)
		edit, err := q.LockOfficeEdit(ctx, c.Document)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if edit.DocKey != c.Key || edit.State != officeStateOpen {
			return nil // an earlier edit, or one ended or being saved
		}
		if edit.Kept && edit.KeptByOpened {
			kept, err = q.KeptOfficeEdit(ctx, c.Document)
			if err == nil {
				// Being saved from now, under the same lock: no one opening it
				// meanwhile joins this edit (they wait for the save, OFFICE_SAVING).
				return setOfficeEdit(ctx, q, c.Document, officeStateSaving, nil, "")
			}
			if !database.IsNoRows(err) {
				return err
			}
			kept = nil
		}
		return setOfficeEdit(ctx, q, c.Document, string(api.OfficeEditStateUnchanged), nil, "")
	})
	if err != nil || kept == nil {
		return err
	}
	return s.saveOfficeData(ctx, c, cb, kept, false, true)
}

// endOfficeEdit records the current edit's end without a file (failed).
func (s *Service) endOfficeEdit(ctx context.Context, c officeClaims, state, message string) error {
	return database.InTx(ctx, s.pool, authz.System(c.Tenant), func(tx pgx.Tx) error {
		q := store.New(tx)
		edit, err := q.LockOfficeEdit(ctx, c.Document)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if edit.DocKey != c.Key || (edit.State != officeStateOpen && edit.State != officeStateSaving) {
			return nil // an earlier edit, or one already ended
		}
		return setOfficeEdit(ctx, q, c.Document, state, nil, message)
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
