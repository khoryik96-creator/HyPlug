package cvformats

// Editing a formatted CV in the Word-like editor (ONLYOFFICE Docs, 1.78.0;
// off unless HP_OFFICE_URL is set): the browser opens the real Word file in
// the editor, with a configuration this API signs (office_token.go). The
// editor fetches the file from this API and, when the last person editing
// closes it, sends it back (office_callback.go): it is saved in place of the
// one it was opened from, which goes to the Bin, as an edit on the page is. A
// blind CV is checked for the candidate's name, email and phone first; one
// that shows any is not saved: HyPlug keeps it (office_edit.kept_docx) until
// it is saved or the CV is deleted, and it is what opens the next time, to fix.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

const (
	officeOff        = "The Word-like editor is not set up on this server: edit the CV on its page."
	officeBeingSaved = "Its last edit is being saved: open it again in a moment."
	// officeSaveStale: an edit whose save never finished (the server stopped
	// mid-save), told to the browser that waited on it once the CV is opened again.
	officeSaveStale = "Saving this edit did not finish, so it may not be saved: if it is not in the list, tell your administrator (the editor keeps a backup copy of it)."
	// officeStaleAfter: an edit still being saved after this is taken as one
	// whose save never finished (a save is given officeSaveTimeout), so the
	// CV opens again.
	officeStaleAfter = 15 * time.Minute
	// officePath is where browsers reach the editor on this site (the HTTPS
	// front passes it on: deploy/Caddyfile); officeScript its script there.
	officePath   = "/office/"
	officeScript = "web-apps/apps/api/documents/api.js"
	// officeFilePath and officeCallbackPath are where the editor reaches this
	// API (inside the server's network; the site itself does not serve them).
	officeFilePath     = "/internal/office/file"
	officeCallbackPath = "/internal/office/callback"
)

// office is the editor's settings, and how it reaches this API.
type office struct {
	cfg          config.Office
	internalBase string // HP_INTERNAL_BASE_URL: this API, as the editor reaches it
	client       *http.Client
	now          func() time.Time
}

// UseOffice turns editing in the Word-like editor on (cfg.Enabled), the
// editor reaching this API at internalBase.
func (m *Module) UseOffice(cfg config.Office, internalBase string) {
	m.svc.office = office{
		cfg: cfg, internalBase: internalBase, now: time.Now,
		client: &http.Client{
			Timeout: 2 * time.Minute,
			// Only the editor's own address is fetched: a redirect elsewhere is not followed.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

// OfficeEditing says whether formatted CVs are edited in the Word-like editor.
func (s *Service) OfficeEditing() api.OfficeEditing {
	return api.OfficeEditing{Enabled: s.office.cfg.Enabled()}
}

// officeFile is a formatted CV the editor may open.
type officeFile struct {
	FormattedFile
	made store.FormattedCv
	// uploaded: one the agency uploaded, of which HyPlug has no record: it
	// stays as it was, and its edit is saved beside it (office_upload.go).
	uploaded bool
}

// officeEditable checks that a document is a formatted CV that is a Word
// (.docx) file, still there (and, through FormattedFile, one p may open: a
// CV with the salary only for someone who may see salaries): one HyPlug
// made, or one the agency uploaded (1.238.0). When it is not, it says why,
// and what to do instead.
func (s *Service) officeEditable(ctx context.Context, tx pgx.Tx, documentID string) (officeFile, error) {
	f, err := s.deps.Files.FormattedFile(ctx, tx, documentID)
	if err != nil {
		return officeFile{}, err
	}
	if err := officeOpens(f); err != nil {
		return officeFile{}, err
	}
	made, err := store.New(tx).GetFormattedCv(ctx, documentID)
	if database.IsNoRows(err) {
		return officeFile{FormattedFile: f, made: uploadedMade(documentID, f), uploaded: true}, nil
	}
	if err != nil {
		return officeFile{}, err
	}
	return officeFile{FormattedFile: f, made: made}, nil
}

// isDocx tells a Word (.docx) file: a zip.
func isDocx(data []byte) bool { return len(data) > 4 && string(data[:2]) == "PK" }

// OpenOfficeEdit opens a formatted CV in the Word-like editor: what the
// browser gives the editor, signed for it.
func (s *Service) OpenOfficeEdit(ctx context.Context, p authz.Principal, documentID string) (api.OfficeEdit, error) {
	if !s.office.cfg.Enabled() {
		return api.OfficeEdit{}, apperr.New(api.ErrorCodeOFFICEOFF, officeOff)
	}
	var out api.OfficeEdit
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		f, err := s.officeEditable(ctx, tx, documentID)
		if err != nil {
			return err
		}
		if _, err := s.deps.Candidates.ForCV(ctx, tx, p, f.CandidateID); err != nil {
			return err
		}
		if f.made.IncludeSalary { // its content goes to the user
			if err := salaryview.In(ctx, tx, s.salaryViews, salaryview.CV, f.CandidateID); err != nil {
				return err
			}
		}
		q := store.New(tx)
		was, err := q.LockOfficeEdit(ctx, documentID)
		if err == nil && was.State == officeStateSaving {
			if s.office.now().Sub(was.UpdatedAt) < officeStaleAfter {
				return apperr.New(api.ErrorCodeOFFICESAVING, officeBeingSaved)
			}
			logx.From(ctx).Warn("office edit save never finished: opened again", "document_id", documentID, "since", was.UpdatedAt)
		}
		if err != nil && !database.IsNoRows(err) {
			return err
		}
		// Its edit is saved beside it: only with room for one more. Asked
		// after the edit's lock, as a save asks it (the same order of locks).
		if f.uploaded {
			if err := s.roomBeside(ctx, tx, f.CandidateID, officeNoRoom); err != nil {
				return err
			}
		}
		opened, err := q.OpenOfficeEdit(ctx, store.OpenOfficeEditParams{
			DocumentID: documentID, CandidateID: f.CandidateID, DocKey: newOfficeKey(documentID), IncludeSalary: f.made.IncludeSalary,
			StaleMessage: officeSaveStale,
		})
		if err != nil {
			return err
		}
		row := store.GetOfficeEditRow(opened)
		editor, err := s.editorFor(p, documentID, row.DocKey, f.FileName)
		if err != nil {
			return err
		}
		if out, err = officeEditOf(row, f.made.Blind, f.uploaded); err != nil {
			return err
		}
		if err := s.keptIn(ctx, tx, p, row, &out); err != nil {
			return err
		}
		out.Editor.Set(editor)
		return audit.Record(ctx, tx, audit.Entry{Action: "cv.office_opened", EntityType: "candidate", EntityID: f.CandidateID, Changes: map[string]any{
			"documentId": documentID, "blind": f.made.Blind, "uploaded": f.uploaded,
		}})
	})
	return out, err
}

// GetOfficeEdit returns how the last edit of a formatted CV in the editor
// went; with key, how that edit went, when the CV was opened again since and
// HyPlug knows (the edit before the current one).
func (s *Service) GetOfficeEdit(ctx context.Context, p authz.Principal, documentID string, key *string) (api.OfficeEdit, error) {
	var out api.OfficeEdit
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetOfficeEdit(ctx, documentID)
		if database.IsNoRows(err) {
			return apperr.NotFound("edit of this CV")
		}
		if err != nil {
			return err
		}
		blind, uploaded, err := s.howMade(ctx, tx, documentID)
		if err != nil {
			return err
		}
		if out, err = officeEditOf(asked(row, key), blind, uploaded); err != nil {
			return err
		}
		return s.keptIn(ctx, tx, p, row, &out)
	})
	return out, err
}

// keptIn says on out whether the CV's file holds changes kept from an earlier
// edit, not saved, and whose (by name, when known): the editor opens them in
// place of the CV, so the person opening it is told.
func (s *Service) keptIn(ctx context.Context, tx pgx.Tx, p authz.Principal, row store.GetOfficeEditRow, out *api.OfficeEdit) error {
	out.Kept = row.Kept
	out.KeptBy.SetNull()
	if !row.Kept || row.KeptBy == nil {
		return nil
	}
	out.KeptByYou = *row.KeptBy == p.UserID
	names, err := s.deps.Users.UserNames(ctx, tx, []string{*row.KeptBy})
	if err != nil {
		return err
	}
	if name := names[*row.KeptBy]; name != "" {
		out.KeptBy.Set(name)
	}
	return nil
}

// newOfficeKey is a new key for an edit of a document in the editor (it
// keeps each document's edits under its key, so each edit has its own).
func newOfficeKey(documentID string) string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return documentID + "-" + hex.EncodeToString(b)
}

// asked is the edit a browser asks about by its key: the current one, or the
// one before it (last_*), when that is the one; else the current one (its key
// says it is another edit).
func asked(row store.GetOfficeEditRow, key *string) store.GetOfficeEditRow {
	if key == nil || *key == row.DocKey || row.LastKey == nil || *row.LastKey != *key || row.LastState == nil {
		return row
	}
	row.DocKey, row.State, row.SavedDocumentID, row.Message = *key, *row.LastState, row.LastSavedDocumentID, row.LastMessage
	return row
}

// officeStateSaving: closed, its file being fetched and saved. Shown as open
// (the browser waits on); a new edit waits for it (OFFICE_SAVING).
const officeStateSaving = "saving"

func officeEditOf(row store.GetOfficeEditRow, blind, uploaded bool) (api.OfficeEdit, error) {
	state := api.OfficeEditState(row.State)
	if row.State == officeStateSaving {
		state = api.OfficeEditStateOpen
	}
	if !state.Valid() {
		return api.OfficeEdit{}, apperr.New(api.ErrorCodeINTERNAL, "unknown edit state "+row.State)
	}
	out := api.OfficeEdit{DocumentId: row.DocumentID, Key: row.DocKey, Blind: blind, Uploaded: uploaded, State: state, UpdatedAt: row.UpdatedAt}
	out.Editor.SetNull()
	out.KeptBy.SetNull()
	out.SavedDocumentId.SetNull()
	if row.SavedDocumentID != nil {
		out.SavedDocumentId.Set(*row.SavedDocumentID)
	}
	out.Message.SetNull()
	if row.Message != nil {
		out.Message.Set(*row.Message)
	}
	return out, nil
}

// editorFor is the editor's configuration for a document's edit (key),
// signed: the file and where to send it back each carry a token of their own
// (the tenant, document and key), so the editor reaches only this document.
func (s *Service) editorFor(p authz.Principal, documentID, key, fileName string) (api.OfficeEditor, error) {
	o := s.office
	now := o.now()
	fileTok, err := signOffice(o.cfg.JWTSecret, audOfficeFile, p.TenantID, documentID, key, p.UserID, officeFileTTL, now)
	if err != nil {
		return api.OfficeEditor{}, err
	}
	backTok, err := signOffice(o.cfg.JWTSecret, audOfficeCallback, p.TenantID, documentID, key, p.UserID, officeCallbackTTL, now)
	if err != nil {
		return api.OfficeEditor{}, err
	}
	if fileName == "" {
		fileName = "CV.docx"
	}
	name := p.Name
	if name == "" {
		name = p.Email
	}
	config := map[string]any{
		"documentType": "word",
		"document": map[string]any{
			"fileType": "docx",
			// The editor keeps an edit under its key: everyone editing the
			// document at once shares it; each later edit has a new one.
			"key":   key,
			"title": fileName,
			"url":   o.internalBase + officeFilePath + "?t=" + url.QueryEscape(fileTok),
			"permissions": map[string]any{
				"edit": true, "download": true, "print": true, "comment": false, "review": false,
			},
		},
		"editorConfig": map[string]any{
			"callbackUrl": o.internalBase + officeCallbackPath + "?t=" + url.QueryEscape(backTok),
			"mode":        "edit",
			"lang":        "en",
			"user":        map[string]any{"id": p.UserID, "name": name},
			"customization": map[string]any{
				// Saved when the last person editing closes it, not before.
				"forcesave": false,
				// No plugins: nothing in a CV goes to an outside service (AI ones included).
				"plugins": false,
				// No macros: a document's code never runs in the editor.
				"macros":        false,
				"macrosMode":    "disable",
				"compactHeader": true,
				"feedback":      false,
				"help":          false,
				"chat":          false,
				"comments":      false,
			},
		},
	}
	token, err := signConfig(o.cfg.JWTSecret, config, now)
	if err != nil {
		return api.OfficeEditor{}, err
	}
	config["token"] = token
	return api.OfficeEditor{ScriptUrl: officePath + officeScript, Config: config}, nil
}
