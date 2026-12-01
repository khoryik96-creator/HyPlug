package cvformats

// Renaming a formatted CV: the Word file's name, as it is downloaded and
// attached. A blind CV's name may not show the candidate.

import (
	"context"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

const (
	wordExtension = ".docx" // every formatted CV is a Word file (documents.AddFormatted)
	maxNameRunes  = 195     // with its extension, the contract's 200
)

// RenamedFile is a formatted CV's file name from what someone typed: spaces
// tidied, slashes and control characters taken out (a name, never a path),
// and its .docx kept (added back when left out); "" when nothing is left.
func RenamedFile(typed string) string {
	clean := strings.Map(func(r rune) rune {
		if r == '/' || r == '\\' || unicode.IsControl(r) {
			return ' '
		}
		return r
	}, typed)
	name := strings.Join(strings.Fields(clean), " ")
	if strings.HasSuffix(strings.ToLower(name), wordExtension) {
		name = name[:len(name)-len(wordExtension)]
	}
	name = strings.Trim(name, " .") // no dots at either end ("..", a hidden file's name)
	if utf8.RuneCountInString(name) > maxNameRunes {
		name = strings.TrimRight(string([]rune(name)[:maxNameRunes]), " .")
	}
	if name == "" {
		return ""
	}
	return name + wordExtension
}

// RenameFormatted renames a formatted CV the user may see, and returns the
// name saved.
func (s *Service) RenameFormatted(ctx context.Context, p authz.Principal, documentID, typed string) (string, error) {
	name := RenamedFile(typed)
	if name == "" {
		var fe apperr.FieldErrors
		fe.Add("fileName", "Give the CV a name.")
		return "", apperr.Validation(fe)
	}
	openKey := "" // the editor's key for it, when it is open in the Word-like editor
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		candidateID, source, err := s.deps.Files.FormattedOwner(ctx, tx, documentID)
		if database.IsNoRows(err) { // not there, or not one the user may see
			return apperr.NotFound("formatted CV")
		}
		if err != nil {
			return err
		}
		if source != "formatted" {
			return apperr.New(api.ErrorCodeCVNOTRENAMABLE, "Only formatted CVs are renamed; the candidate's own CVs keep the name they came with.")
		}
		cand, err := s.deps.Candidates.ForCV(ctx, tx, p, candidateID)
		if err != nil {
			return err
		}
		if err := blindName(ctx, tx, documentID, name, cand); err != nil {
			return err
		}
		old, err := s.deps.Documents.RenameFormatted(ctx, tx, documentID, name)
		if err != nil {
			return err
		}
		if edit, err := store.New(tx).GetOfficeEdit(ctx, documentID); err == nil && edit.State == officeStateOpen {
			openKey = edit.DocKey
		} else if err != nil && !database.IsNoRows(err) {
			return err
		}
		// An edit saved from the page later is saved under this name too.
		if err := store.New(tx).RenameStudioCvFile(ctx, store.RenameStudioCvFileParams{DocumentID: &documentID, FileName: &name}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "document.renamed", EntityType: "document", EntityID: documentID,
			Changes: map[string]any{"candidateId": candidateID, "from": old, "to": name}})
	})
	if err != nil {
		return "", err
	}
	if openKey != "" && s.office.cfg.Enabled() {
		s.retitle(ctx, documentID, openKey, name) // its own title says it too
	}
	return name, nil
}

// blindName refuses a blind CV a name that shows the candidate (one made
// before HyPlug recorded which were blind is taken as not blind).
func blindName(ctx context.Context, tx pgx.Tx, documentID, name string, c Candidate) error {
	made, err := store.New(tx).GetFormattedCv(ctx, documentID)
	if database.IsNoRows(err) || (err == nil && !made.Blind) {
		return nil
	}
	if err != nil {
		return err
	}
	if kinds := redact.Found(strings.TrimSuffix(name, wordExtension), IdentityOf(c)); len(kinds) > 0 {
		return apperr.New(api.ErrorCodeCVNOTBLIND,
			"A blind CV's name may not show the candidate's "+strings.Join(kinds, " or ")+".")
	}
	return nil
}

// RenameFormattedCv handles PUT /v1/formatted-cvs/{documentId}/name.
func (h *HTTP) RenameFormattedCv(ctx context.Context, req api.RenameFormattedCvRequestObject) (api.RenameFormattedCvResponseObject, error) {
	name, err := h.svc.RenameFormatted(ctx, authz.MustFromContext(ctx), req.DocumentId, req.Body.FileName)
	if err != nil {
		return nil, err
	}
	return api.RenameFormattedCv200JSONResponse{FileName: name}, nil
}
