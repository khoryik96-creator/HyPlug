package notes

// A reference check recorded from a file the referee sent (1.158.0): the file
// is kept on the candidate's CV and files (documents module, as a reference
// file: never read as a CV) and a reference check note, always sensitive,
// links to it. Both are saved in one transaction: if either fails, neither
// is kept (the stored file is removed). Deleting the note deletes its file;
// deleting the file (or moving it to the Bin) leaves the note, showing the
// file as removed.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/saveonce"
)

// ReferenceFiles is what this module needs from the documents module for a
// reference check recorded from a file, each in the caller's transaction.
type ReferenceFiles interface {
	// MaxUploadBytes is the largest file taken (as for a CV).
	MaxUploadBytes() int64
	// PrepareReference checks the file's kind and reads it if it is read
	// there (read is nil otherwise), before the transaction.
	PrepareReference(fileName string, data []byte) (contentType string, read *api.DocumentTextExtractedJob, err error)
	// AddReference keeps the file, as prepared, on the candidate's CV and
	// files; undo removes the stored file if the transaction rolls back.
	AddReference(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, fileName, contentType string, read *api.DocumentTextExtractedJob, data []byte) (documentID, keptName string, undo func(), err error)
	// VisibleReferences says which files are still on CV and files.
	VisibleReferences(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error)
	// RemoveReference deletes the file; after removes its stored files once
	// the transaction is committed.
	RemoveReference(ctx context.Context, tx pgx.Tx, documentID string) (after func(), err error)
}

// KeepReferenceFilesWith tells the module where reference files are kept.
func (m *Module) KeepReferenceFilesWith(f ReferenceFiles) { m.service.files = f }

// MayRecordReferenceFile reports whether p may record a reference check from
// a file: write notes, upload documents, and read sensitive notes (the note
// and its file are sensitive).
func MayRecordReferenceFile(p authz.Principal) bool {
	return p.Can(api.PermissionNotesCreate) && p.Can(api.PermissionDocumentsCreate) && p.Can(api.PermissionNotesSensitiveRead)
}

// CreateReferenceFromFile records a reference check from a file: the file on
// the candidate's CV and files, and its note (sensitive), together.
func (s *Service) CreateReferenceFromFile(ctx context.Context, p authz.Principal, candidateID, fileName string, data []byte, in ReferenceFromFile) (Note, error) {
	if s.files == nil {
		return Note{}, apperr.New(api.ErrorCodeINTERNAL, "reference files are not available")
	}
	if !MayRecordReferenceFile(p) {
		return Note{}, apperr.New(api.ErrorCodeFORBIDDEN,
			"Your role may not record a reference check from a file: it is kept as a sensitive note (it needs notes.sensitive:read and documents:create).")
	}
	body, errs := ReferenceFileBody(in)
	if err := errs.Err(); err != nil {
		return Note{}, err
	}
	// The file is checked and read before the transaction: none is held
	// while it is sniffed or parsed.
	contentType, read, err := s.files.PrepareReference(fileName, data)
	if err != nil {
		return Note{}, err
	}
	d := Draft{SubjectType: "candidate", SubjectID: candidateID, Kind: KindReference, Body: body, Sensitive: true, SaveKey: in.SaveKey}
	file := sha256.Sum256(data)
	d.savePrint = printOf(d, fileName, hex.EncodeToString(file[:]))
	var out Note
	undo := func() {}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		undo() // a transaction tried again: the file stored by the try before goes
		undo = func() {}
		saved, err := s.savedAlready(ctx, tx, d)
		if err != nil {
			return err
		}
		if saved != nil { // sent again: the one kept the first time, with its file
			out = *saved
			return nil
		}
		documentID, name, removeFile, err := s.files.AddReference(ctx, tx, p.TenantID, p.UserID, candidateID, fileName, contentType, read, data)
		undo = removeFile
		if err != nil {
			return err
		}
		out, err = s.createIn(ctx, tx, p, d)
		if err != nil {
			return err
		}
		if err := store.New(tx).InsertNoteFile(ctx, store.InsertNoteFileParams{NoteID: out.ID, DocumentID: documentID, FileName: name}); err != nil {
			return err
		}
		out.File = &File{DocumentID: documentID, FileName: name, Available: true}
		return nil
	})
	if err != nil {
		undo() // nothing was kept, so nothing refers to the file
	}
	return out, err
}

// filesOf fills in the file each reference check was recorded from, and
// whether it is still on CV and files, in the caller's transaction.
func (s *Service) filesOf(ctx context.Context, tx pgx.Tx, notes []Note) error {
	ids := make([]string, 0, len(notes))
	for _, n := range notes {
		if n.Kind == KindReference {
			ids = append(ids, n.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := store.New(tx).NoteFiles(ctx, ids)
	if err != nil || len(rows) == 0 {
		return err
	}
	docs := make([]string, len(rows))
	for i, r := range rows {
		docs[i] = r.DocumentID
	}
	visible := map[string]bool{}
	if s.files != nil {
		if visible, err = s.files.VisibleReferences(ctx, tx, docs); err != nil {
			return err
		}
	}
	byNote := make(map[string]File, len(rows))
	for _, r := range rows {
		byNote[r.NoteID] = File{DocumentID: r.DocumentID, FileName: r.FileName, Available: visible[r.DocumentID]}
	}
	for i := range notes {
		if f, ok := byNote[notes[i].ID]; ok {
			notes[i].File = &f
		}
	}
	return nil
}

// removeFileOf deletes the file a note was recorded from, with the note, in
// its transaction; after removes the stored files once it is committed.
func (s *Service) removeFileOf(ctx context.Context, tx pgx.Tx, noteID string) (after func(), err error) {
	after = func() {}
	rows, err := store.New(tx).NoteFiles(ctx, []string{noteID})
	if err != nil || len(rows) == 0 || s.files == nil {
		return after, err
	}
	return s.files.RemoveReference(ctx, tx, rows[0].DocumentID)
}

// withFile adds a note's file to its contract form.
func withFile(out api.Note, n Note) api.Note {
	if n.File != nil {
		out.File = &api.NoteFile{DocumentId: n.File.DocumentID, FileName: n.File.FileName, Available: n.File.Available}
	}
	return out
}

// CreateReferenceFromFile handles POST /v1/notes/reference-file
// (multipart/form-data: candidateId, file, and optional refereeName,
// refereeRole, note and saveKey, in any order).
func (h *HTTP) CreateReferenceFromFile(ctx context.Context, req api.CreateReferenceFromFileRequestObject) (api.CreateReferenceFromFileResponseObject, error) {
	p := authz.MustFromContext(ctx)
	if !MayRecordReferenceFile(p) { // before reading a file that would not be kept
		return nil, apperr.New(api.ErrorCodeFORBIDDEN,
			"Your role may not record a reference check from a file: it is kept as a sensitive note (it needs notes.sensitive:read and documents:create).")
	}
	maxBytes := int64(10 << 20)
	if h.svc.files != nil {
		maxBytes = h.svc.files.MaxUploadBytes()
	}
	var candidateID, fileName string
	var in ReferenceFromFile
	var data []byte
	var fields apperr.FieldErrors
	text := func(r io.Reader, limit int64) (string, error) {
		b, err := io.ReadAll(io.LimitReader(r, limit))
		return string(b), err
	}
	for {
		part, err := req.Body.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, uploadReadError(err)
		}
		var v string
		switch part.FormName() {
		case "candidateId":
			v, err = text(part, 64)
			candidateID = strings.TrimSpace(v)
		case "refereeName":
			in.RefereeName, err = text(part, 4*maxReferee+1)
		case "refereeRole":
			in.RefereeRole, err = text(part, 4*maxReferee+1)
		case "note":
			in.Note, err = text(part, 4*maxReferenceNote+1)
		case "saveKey":
			in.SaveKey, err = text(part, 65)
			fields = append(fields, saveonce.CheckKey(in.SaveKey)...)
		case "file":
			fileName = part.FileName()
			data, err = io.ReadAll(io.LimitReader(part, maxBytes+1))
			if err == nil && int64(len(data)) > maxBytes {
				return nil, apperr.New(api.ErrorCodePAYLOADTOOLARGE, fmt.Sprintf("Files can be at most %d MB.", maxBytes>>20))
			}
		default:
			fields.Add(part.FormName(), "unexpected field; send candidateId, file and optional refereeName, refereeRole, note and saveKey")
		}
		if err != nil {
			return nil, uploadReadError(err)
		}
	}
	if candidateID == "" {
		fields.Add("candidateId", "is required")
	}
	if len(data) == 0 {
		fields.Add("file", "is required and must not be empty")
	}
	if err := fields.Err(); err != nil {
		return nil, err
	}
	n, err := h.svc.CreateReferenceFromFile(ctx, p, candidateID, fileName, data, in)
	if err != nil {
		return nil, err
	}
	return api.CreateReferenceFromFile201JSONResponse(withFile(toAPI(n), n)), nil
}

// uploadReadError is a multipart body that could not be read: too large
// (413, as the server's own limit says) or not multipart (400).
func uploadReadError(err error) error {
	if _, ok := apperr.As(err); ok {
		return err
	}
	if strings.Contains(err.Error(), "request body too large") {
		return err
	}
	return apperr.Validation(apperr.FieldErrors{{Field: "body", Message: "is not a valid multipart/form-data upload"}})
}
