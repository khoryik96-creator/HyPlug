package attachments

import (
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the attachments operations of the contract.
type HTTP struct {
	svc            *Service
	maxUploadBytes int64
}

// ListAttachments handles GET /v1/attachments.
func (h *HTTP) ListAttachments(ctx context.Context, req api.ListAttachmentsRequestObject) (api.ListAttachmentsResponseObject, error) {
	files, err := h.svc.List(ctx, authz.MustFromContext(ctx), string(req.Params.SubjectType), req.Params.SubjectId)
	if err != nil {
		return nil, err
	}
	out := api.ListAttachments200JSONResponse{Items: make([]api.Attachment, len(files))}
	for i, f := range files {
		out.Items[i] = toAPI(f)
	}
	return out, nil
}

// CountPlacementAttachments handles GET /v1/attachments/placement-counts.
func (h *HTTP) CountPlacementAttachments(ctx context.Context, _ api.CountPlacementAttachmentsRequestObject) (api.CountPlacementAttachmentsResponseObject, error) {
	counts, err := h.svc.PlacementCounts(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.CountPlacementAttachments200JSONResponse{Items: make([]api.AttachmentCount, 0, len(counts))}
	for id, n := range counts {
		out.Items = append(out.Items, api.AttachmentCount{SubjectId: id, Files: n})
	}
	return out, nil
}

// AddAttachment handles POST /v1/attachments.
func (h *HTTP) AddAttachment(ctx context.Context, req api.AddAttachmentRequestObject) (api.AddAttachmentResponseObject, error) {
	form, err := readForm(req.Body, h.maxUploadBytes)
	if err != nil {
		return nil, err
	}
	f, err := h.svc.Add(ctx, authz.MustFromContext(ctx), form.subjectType, form.subjectID, form.name, form.data)
	if err != nil {
		return nil, err
	}
	return api.AddAttachment201JSONResponse(toAPI(f)), nil
}

// DeleteAttachment handles DELETE /v1/attachments/{attachmentId}.
func (h *HTTP) DeleteAttachment(ctx context.Context, req api.DeleteAttachmentRequestObject) (api.DeleteAttachmentResponseObject, error) {
	if err := h.svc.Delete(ctx, authz.MustFromContext(ctx), req.AttachmentId); err != nil {
		return nil, err
	}
	return api.DeleteAttachment204Response{}, nil
}

// GetAttachmentFile handles GET /v1/attachments/{attachmentId}/file.
func (h *HTTP) GetAttachmentFile(ctx context.Context, req api.GetAttachmentFileRequestObject) (api.GetAttachmentFileResponseObject, error) {
	f, err := h.svc.File(ctx, authz.MustFromContext(ctx), req.AttachmentId)
	if err != nil {
		return nil, err
	}
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": f.FileName})
	return api.GetAttachmentFile200ApplicationoctetStreamResponse{
		Body: f.Body, ContentLength: f.Size, // the file, as it is read: not all in memory
		Headers: api.GetAttachmentFile200ResponseHeaders{ContentDisposition: &disposition},
	}, nil
}

func toAPI(f Attachment) api.Attachment {
	out := api.Attachment{Id: f.ID, FileName: f.FileName, ContentType: f.ContentType, SizeBytes: f.SizeBytes, CreatedAt: f.CreatedAt,
		CreatedByName: c.OrNull(f.CreatedByName), SourceType: c.OrNull(f.SourceType)}
	if f.ImportedFrom != nil {
		from := api.AttachmentImportedFrom(*f.ImportedFrom)
		out.ImportedFrom = c.OrNull(&from)
	} else {
		out.ImportedFrom = c.OrNull[api.AttachmentImportedFrom](nil)
	}
	return out
}

type form struct {
	subjectType, subjectID, name string
	data                         []byte
}

// readForm reads the upload form: whose the file is, and the file.
func readForm(r *multipart.Reader, limit int64) (form, error) {
	var f form
	refuse := func(field, message string) (form, error) {
		return form{}, apperr.Validation(apperr.FieldErrors{{Field: field, Message: message}})
	}
	for {
		part, err := r.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return refuse("body", "is not a valid multipart/form-data form")
		}
		switch part.FormName() {
		case "subjectType", "subjectId":
			b, err := io.ReadAll(io.LimitReader(part, 41))
			if err != nil || len(b) > 40 {
				return refuse(part.FormName(), "could not be read")
			}
			if part.FormName() == "subjectId" {
				f.subjectID = strings.TrimSpace(string(b))
			} else {
				f.subjectType = string(b)
			}
		case "file":
			f.name = part.FileName()
			if f.data, err = io.ReadAll(io.LimitReader(part, limit+1)); err != nil {
				return refuse("file", "could not be read")
			}
			if int64(len(f.data)) > limit {
				return form{}, apperr.New(api.ErrorCodePAYLOADTOOLARGE, "The file is too large.")
			}
		default:
			return refuse(part.FormName(), "unexpected field")
		}
	}
	if f.subjectID == "" {
		return refuse("subjectId", "is required")
	}
	return f, nil
}
