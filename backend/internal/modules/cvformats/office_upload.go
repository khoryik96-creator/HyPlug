package cvformats

// A formatted CV the agency uploaded (a Word file in its own format, not made
// by HyPlug) opens in the Word-like editor too (1.238.0). The uploaded file
// stays as it was, never changed nor moved to the Bin: the edit is saved
// beside it, as a new formatted CV named as it is with "(edited)"
// (formatted_cv.from_upload: still not taken for one HyPlug made, so never
// sent to clients as one; its own next edits replace it, as an edit of any
// formatted CV does). So it opens only when the candidate has room for one
// more formatted CV. A formatted CV that is not a Word (.docx) file does not
// open: the recruiter is told why, and what to do instead.

import (
	"context"
	"path"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

const (
	officeNotFormatted = "Only a formatted CV opens in the Word-like editor: tag this CV as formatted first, or format the candidate's CV with CV Studio."
	// officeNoRoom: an uploaded CV not opened, as its edit could not be saved.
	officeNoRoom = "An uploaded CV stays as it was: your edit is saved beside it as a new formatted CV, and this candidate has no room for another. " +
		"Move one of their formatted CVs (or another of their files) to the Bin, then open this CV again."
	// officeNoRoomSaved: an edit of an uploaded CV not saved, for the same reason (room was taken while it was edited).
	officeNoRoomSaved = "This candidate had no room for another formatted CV, so your edit was not saved beside the uploaded CV (it is kept, and the uploaded CV is as it was): " +
		"move one of their formatted CVs (or another of their files) to the Bin, then open this CV again and close it to save."
	// editedMark ends the name of the new formatted CV an uploaded one's edit is saved as.
	editedMark = " (edited)"
)

// officeOpens checks that a document is a formatted CV the editor opens: a
// Word (.docx) file, as its bytes say (never its name). When it is not, it
// says what the file is and what to do instead.
func officeOpens(f FormattedFile) error {
	if f.Source != "formatted" {
		return apperr.New(api.ErrorCodeOFFICENOTEDITABLE, officeNotFormatted)
	}
	kind, _ := filekind.Detect(f.FileName, f.Data)
	switch kind {
	case filekind.DOCX:
		return nil
	case filekind.DOC:
		return apperr.New(api.ErrorCodeOFFICENOTEDITABLE, "This formatted CV is an old Word file (.doc), and the Word-like editor opens only .docx files: "+
			"open it in Word, save it as a Word Document (.docx) and upload that as a formatted CV to edit it here. This .doc stays as it is.")
	case filekind.PDF:
		return apperr.New(api.ErrorCodeOFFICENOTEDITABLE, "This formatted CV is a PDF, and the Word-like editor opens only Word files (.docx): "+
			"upload the CV as a Word file (.docx) to edit it here, or format the candidate's CV again with CV Studio. This PDF stays as it is.")
	}
	what := map[string]string{filekind.ODT: "an OpenDocument file (.odt)", filekind.RTF: "a Rich Text file (.rtf)", filekind.TXT: "a text file"}[kind]
	if what == "" {
		what = "not a Word file"
		if filekind.IsImage(kind) {
			what = "a picture"
		}
	}
	return apperr.New(api.ErrorCodeOFFICENOTEDITABLE, "This formatted CV is "+what+", and the Word-like editor opens only Word files (.docx): "+
		"save it as a Word Document (.docx) and upload that as a formatted CV to edit it here.")
}

// uploadedMade is how HyPlug takes a formatted CV it has no record of (one
// uploaded): blind when its name says so (as a rename takes it), never with
// the salary (HyPlug put none in it).
func uploadedMade(documentID string, f FormattedFile) store.FormattedCv {
	return store.FormattedCv{DocumentID: documentID, CandidateID: f.CandidateID, Blind: blindMarkRe.MatchString(f.FileName)}
}

// howMade says whether a formatted CV is blind, and whether it is one
// uploaded (no record of it), in tx.
func (s *Service) howMade(ctx context.Context, tx pgx.Tx, documentID string) (blind, uploaded bool, err error) {
	made, err := store.New(tx).GetFormattedCv(ctx, documentID)
	if err == nil {
		return made.Blind, false, nil
	}
	if !database.IsNoRows(err) {
		return false, false, err
	}
	name, err := s.deps.Documents.FormattedName(ctx, tx, documentID)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
		return false, true, nil // in the Bin since: its name is not asked
	}
	return err == nil && blindMarkRe.MatchString(name), true, err
}

// roomBeside checks that a candidate has room for one more formatted CV
// (an uploaded one's edit, saved beside it); when not, it answers message.
func (s *Service) roomBeside(ctx context.Context, tx pgx.Tx, candidateID, message string) error {
	err := s.deps.Documents.CheckFormattedCapacity(ctx, tx, candidateID, nil)
	if e, ok := apperr.As(err); ok && (e.Code == api.ErrorCodeDOCUMENTLIMIT || e.Code == api.ErrorCodeFILELIMIT) {
		return apperr.New(api.ErrorCodeOFFICENOTEDITABLE, message)
	}
	return err
}

// editedName is the name an uploaded CV's edit is saved under: its own, with
// "(edited)" (once).
func editedName(name string) string {
	if name == "" {
		name = "CV.docx"
	}
	ext, stem := path.Ext(name), name
	switch strings.ToLower(ext) {
	case ".docx", ".doc":
		stem = strings.TrimSuffix(name, ext)
	}
	if !strings.EqualFold(ext, ".docx") {
		ext = ".docx"
	}
	stem = strings.TrimSpace(stem)
	if strings.HasSuffix(strings.ToLower(stem), strings.ToLower(editedMark)) {
		return stem + ext
	}
	return stem + editedMark + ext
}
