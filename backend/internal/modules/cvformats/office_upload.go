package cvformats

// A formatted CV the agency uploaded (a Word file in its own format, not made
// by HyPlug) opens in the Word-like editor too (1.238.0). Its edit is saved
// in its place, under its own name, as an edit of one HyPlug made is
// (1.248.0; before, it was saved beside it as a copy named "(edited)", which
// is now edited in its own place as any formatted CV). The edited one is
// recorded with formatted_cv.from_upload: still not taken for one HyPlug
// made (on a client link the recruiter is told which it is). A formatted CV that is not a Word
// (.docx) file does not open: the recruiter is told why, and what to do
// instead.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

const officeNotFormatted = "Only a formatted CV opens in the Word-like editor: tag this CV as formatted first, or format the candidate's CV with CV Studio."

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

// isBlind says whether a formatted CV is blind, in tx: as recorded, or, for
// one uploaded (no record of it), as its name says.
func (s *Service) isBlind(ctx context.Context, tx pgx.Tx, documentID string) (bool, error) {
	made, err := store.New(tx).GetFormattedCv(ctx, documentID)
	if err == nil {
		return made.Blind, nil
	}
	if !database.IsNoRows(err) {
		return false, err
	}
	name, err := s.deps.Documents.FormattedName(ctx, tx, documentID)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
		return false, nil // in the Bin since: its name is not asked
	}
	return err == nil && blindMarkRe.MatchString(name), err
}
