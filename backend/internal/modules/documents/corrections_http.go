package documents

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// RecordCvReadingFeedback handles POST /v1/documents/{documentId}/reading-feedback.
func (h *HTTP) RecordCvReadingFeedback(ctx context.Context, req api.RecordCvReadingFeedbackRequestObject) (api.RecordCvReadingFeedbackResponseObject, error) {
	var unticked []string
	var readWrong *bool
	if req.Body != nil {
		readWrong = req.Body.ReadWrong
		if req.Body.Unticked != nil {
			for _, f := range *req.Body.Unticked {
				unticked = append(unticked, string(f))
			}
		}
	}
	doc, err := h.svc.RecordFeedback(ctx, authz.MustFromContext(ctx), req.DocumentId, unticked, readWrong)
	if err != nil {
		return nil, err
	}
	return api.RecordCvReadingFeedback200JSONResponse(documentToAPI(doc, false)), nil
}

// ListCvReadingCorrections handles GET /v1/cv-reading-corrections.
func (h *HTTP) ListCvReadingCorrections(ctx context.Context, _ api.ListCvReadingCorrectionsRequestObject) (api.ListCvReadingCorrectionsResponseObject, error) {
	out, err := h.svc.Corrections(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.ListCvReadingCorrections200JSONResponse(out), nil
}
