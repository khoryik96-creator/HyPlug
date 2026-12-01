package cvformats

// Renaming a formatted CV: the Word file's name, as it is downloaded and
// attached. A blind CV's name may not show the candidate.

import (
	"context"
	"path"
	"regexp"
	"slices"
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
	maxNameRunes = 200 // the contract's, with its extension
	blindMark    = "(Blinded)"
)

// blindMarkRe finds the blind mark however it was typed.
var blindMarkRe = regexp.MustCompile(`(?i)\(\s*blinded\s*\)`)

// RenamedFile is a formatted CV's file name from what someone typed: spaces
// tidied, slashes, control and invisible characters taken out (a name, never
// a path), with the extension the file has (ext, e.g. ".docx"; added back when
// left out), and "(Blinded)" on a blind CV's name only, as the app tells blind
// CVs by it; "" when nothing is left.
func RenamedFile(typed, ext string, blind bool) string {
	clean := strings.Map(func(r rune) rune {
		switch {
		case r == '/' || r == '\\' || unicode.IsControl(r):
			return ' '
		case unicode.Is(unicode.Cf, r): // zero-width and right-to-left marks: unseen, and they hide what a name says
			return -1
		}
		return r
	}, typed)
	name := strings.Join(strings.Fields(blindMarkRe.ReplaceAllString(clean, " ")), " ")
	if ext != "" && strings.HasSuffix(strings.ToLower(name), strings.ToLower(ext)) {
		name = name[:len(name)-len(ext)]
	}
	name = strings.Trim(name, " .") // no dots at either end ("..", a hidden file's name)
	if name == "" {
		return ""
	}
	mark := ""
	if blind {
		mark = " " + blindMark
	}
	if room := max(1, maxNameRunes-utf8.RuneCountInString(mark+ext)); utf8.RuneCountInString(name) > room {
		name = strings.TrimRight(string([]rune(name)[:room]), " .")
	}
	return name + mark + ext
}

// fileExtRe is what an extension looks like (".docx", ".pdf"), not the end
// of a name with a dot in it ("Siti_A.Rahman", "CV v1.2").
var fileExtRe = regexp.MustCompile(`^\.[A-Za-z][A-Za-z0-9]{1,4}$`)

// fileExt is a file name's extension, ".docx" when it has none.
func fileExt(name string) string {
	if ext := path.Ext(name); fileExtRe.MatchString(ext) {
		return ext
	}
	return ".docx"
}

// RenameFormatted renames a formatted CV the user may see, and returns the
// name saved.
func (s *Service) RenameFormatted(ctx context.Context, p authz.Principal, documentID, typed string) (string, error) {
	var name string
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
		// Locks in the order every save takes them: the Word editor's edit,
		// the page editor's copy, then the document (office_save.go, edit.go).
		q := store.New(tx)
		if edit, err := q.LockOfficeEdit(ctx, documentID); err == nil && edit.State == officeStateOpen {
			openKey = edit.DocKey
		} else if err != nil && !database.IsNoRows(err) {
			return err
		}
		old, err := s.deps.Documents.FormattedName(ctx, tx, documentID)
		if err != nil {
			return err // replaced by an edit saved meanwhile: NOT_FOUND
		}
		blind, err := isBlind(ctx, tx, documentID, old)
		if err != nil {
			return err
		}
		if name = RenamedFile(typed, fileExt(old), blind); name == "" {
			var fe apperr.FieldErrors
			fe.Add("fileName", "Give the CV a name.")
			return apperr.Validation(fe)
		}
		cand, err := s.deps.Candidates.ForCV(ctx, tx, p, candidateID)
		if err != nil {
			return err
		}
		if blind {
			if err := blindName(name, cand); err != nil {
				return err
			}
		}
		// An edit saved from the page later keeps this name.
		if err := q.RenameStudioCvFile(ctx, store.RenameStudioCvFileParams{DocumentID: &documentID, FileName: &name}); err != nil {
			return err
		}
		if _, err := s.deps.Documents.RenameFormatted(ctx, tx, documentID, name); err != nil {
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

// isBlind says whether a formatted CV is blind: as HyPlug recorded it, or,
// for one made before it recorded that, by its "(Blinded)" name.
func isBlind(ctx context.Context, tx pgx.Tx, documentID, name string) (bool, error) {
	made, err := store.New(tx).GetFormattedCv(ctx, documentID)
	if database.IsNoRows(err) {
		return blindMarkRe.MatchString(name), nil
	}
	return err == nil && made.Blind, err
}

// blindName refuses a blind CV a name that shows the candidate: their name
// however it is written in a file name, email, phone or LinkedIn address.
func blindName(name string, c Candidate) error {
	stem := strings.TrimSuffix(name, path.Ext(name))
	id := IdentityOf(c)
	kinds := redact.Found(stem, id)
	if !slices.Contains(kinds, "name") && id.InFileName(stem) {
		kinds = append([]string{"name"}, kinds...)
	}
	if handle := linkedInHandle(val(c.LinkedIn)); handle != "" && strings.Contains(strings.ToLower(stem), handle) {
		kinds = append(kinds, "LinkedIn profile")
	}
	if len(kinds) > 0 {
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
