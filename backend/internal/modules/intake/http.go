package intake

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// maxLinkedinURL bounds the linkedinUrl field (as the contract does).
const maxLinkedinURL = 500

// senderFields are who sent a file (1.192.0), with the most bytes each may
// have (four a character: the contract counts characters). An app not yet
// updated still sends them: they are taken and ignored, as only the CV says
// who someone is (1.220.1).
var senderFields = map[string]int{"senderName": 4 * 200, "senderPhone": 4 * 40, "senderEmail": 4 * 320}

// HTTP adapts the service to the generated API interface.
type HTTP struct {
	svc            *Service
	maxUploadBytes int64
}

// ListCvImports handles GET /v1/cv-imports.
func (h *HTTP) ListCvImports(ctx context.Context, _ api.ListCvImportsRequestObject) (api.ListCvImportsResponseObject, error) {
	all, err := h.svc.List(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.CvImportList{Items: make([]api.CvImport, len(all))}
	for i, imp := range all {
		out.Items[i] = importToAPI(imp)
	}
	return api.ListCvImports200JSONResponse(out), nil
}

// CreateCvImport handles POST /v1/cv-imports.
func (h *HTTP) CreateCvImport(ctx context.Context, req api.CreateCvImportRequestObject) (api.CreateCvImportResponseObject, error) {
	free := req.Body.FreeRules != nil && *req.Body.FreeRules
	imp, err := h.svc.Create(ctx, authz.MustFromContext(ctx), req.Body.Source, free)
	if err != nil {
		return nil, err
	}
	return api.CreateCvImport201JSONResponse(importToAPI(imp)), nil
}

// GetCvImportAiUse handles GET /v1/cv-imports/ai-use.
func (h *HTTP) GetCvImportAiUse(ctx context.Context, req api.GetCvImportAiUseRequestObject) (api.GetCvImportAiUseResponseObject, error) {
	use, err := h.svc.AIUse(ctx, authz.MustFromContext(ctx), req.Params.Files)
	if err != nil {
		return nil, err
	}
	return api.GetCvImportAiUse200JSONResponse{Ask: use.Ask, Tokens: use.Tokens, PercentOfLeft: use.PercentOfLeft, PercentOfMonth: c.OrNull(use.PercentOfMonth)}, nil
}

// GetCvImport handles GET /v1/cv-imports/{cvImportId}.
func (h *HTTP) GetCvImport(ctx context.Context, req api.GetCvImportRequestObject) (api.GetCvImportResponseObject, error) {
	imp, err := h.svc.Get(ctx, authz.MustFromContext(ctx), req.CvImportId)
	if err != nil {
		return nil, err
	}
	return api.GetCvImport200JSONResponse(importToAPI(imp)), nil
}

// CheckCvImportLinkedin handles GET /v1/cv-imports/linkedin-check.
func (h *HTTP) CheckCvImportLinkedin(ctx context.Context, req api.CheckCvImportLinkedinRequestObject) (api.CheckCvImportLinkedinResponseObject, error) {
	owner, err := h.svc.CheckLinkedin(ctx, authz.MustFromContext(ctx), req.Params.LinkedinUrl)
	if err != nil {
		return nil, err
	}
	return api.CheckCvImportLinkedin200JSONResponse{InHyplug: owner.Found, CandidateId: c.OrNull(owner.ID), CandidateName: c.OrNull(owner.Name)}, nil
}

// AddCvImportFile handles POST /v1/cv-imports/{cvImportId}/files (multipart, one file).
func (h *HTTP) AddCvImportFile(ctx context.Context, req api.AddCvImportFileRequestObject) (api.AddCvImportFileResponseObject, error) {
	var fileName, linkedinURL string
	var data []byte
	for {
		part, err := req.Body.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, apperr.Validation(apperr.FieldErrors{{Field: "body", Message: "is not a valid multipart/form-data form"}})
		}
		if part.FormName() == "linkedinUrl" { // the LinkedIn profile the file was saved from (1.150.0)
			value, err := io.ReadAll(io.LimitReader(part, maxLinkedinURL+1))
			if err != nil { // a cut-off body, as for the file
				return nil, apperr.Validation(apperr.FieldErrors{{Field: "linkedinUrl", Message: "could not be read"}})
			}
			if len(value) > maxLinkedinURL {
				return nil, apperr.Validation(apperr.FieldErrors{{Field: "linkedinUrl", Message: "must be at most 500 characters"}})
			}
			linkedinURL = strings.TrimSpace(string(value))
			continue
		}
		if most, ok := senderFields[part.FormName()]; ok {
			value, err := io.ReadAll(io.LimitReader(part, int64(most)+1))
			if err != nil || len(value) > most {
				return nil, apperr.Validation(apperr.FieldErrors{{Field: part.FormName(), Message: fmt.Sprintf("must be at most %d characters", most)}})
			}
			continue // ignored
		}
		if part.FormName() != "file" {
			return nil, apperr.Validation(apperr.FieldErrors{{Field: part.FormName(), Message: "unexpected field; send only file, linkedinUrl and who sent it"}})
		}
		fileName = part.FileName()
		if data, err = io.ReadAll(io.LimitReader(part, h.maxUploadBytes+1)); err != nil {
			return nil, apperr.Validation(apperr.FieldErrors{{Field: "file", Message: "could not be read"}})
		}
		if int64(len(data)) > h.maxUploadBytes {
			return nil, apperr.New(api.ErrorCodePAYLOADTOOLARGE, fmt.Sprintf("Files can be at most %d MB.", h.maxUploadBytes>>20))
		}
	}
	if len(data) == 0 {
		return nil, apperr.Validation(apperr.FieldErrors{{Field: "file", Message: "is required and must not be empty"}})
	}
	if fileName == "" {
		fileName = "CV"
	}
	if r := []rune(fileName); len(r) > 255 {
		fileName = string(r[:255])
	}
	item, err := h.svc.AddFile(ctx, authz.MustFromContext(ctx), req.CvImportId, fileName, linkedinURL, data)
	if err != nil {
		return nil, err
	}
	return api.AddCvImportFile201JSONResponse(itemToAPI(item)), nil
}

func itemToAPI(it Item) api.CvImportItem {
	return api.CvImportItem{
		Id: it.ID, FileName: it.FileName, Status: api.CvImportItemStatus(it.Status), CandidateId: c.OrNull(it.CandidateID),
		CandidateName: c.OrNull(it.CandidateName), Error: c.OrNull(it.Error), UpdatedAt: it.UpdatedAt,
	}
}

func importToAPI(imp Import) api.CvImport {
	statuses := make([]string, len(imp.Items))
	items := make([]api.CvImportItem, len(imp.Items))
	for i, it := range imp.Items {
		statuses[i], items[i] = it.Status, itemToAPI(it)
	}
	n := Counts(statuses)
	return api.CvImport{
		Id: imp.ID, Source: imp.Source, CreatedAt: imp.CreatedAt, Items: items,
		Counts: api.CvImportCounts{Reading: n[Reading], Created: n[Created], Added: n[Added], Unread: n[Unread], Failed: n[Failed], Duplicate: n[Duplicate]},
	}
}
