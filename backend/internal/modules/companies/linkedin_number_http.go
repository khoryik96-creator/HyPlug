package companies

import (
	"context"
	"time"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetCompanyLinkedinNumber handles GET /v1/companies/{companyId}/linkedin-number.
func (h *HTTP) GetCompanyLinkedinNumber(ctx context.Context, req api.GetCompanyLinkedinNumberRequestObject) (api.GetCompanyLinkedinNumberResponseObject, error) {
	n, err := h.svc.LinkedinNumber(ctx, authz.MustFromContext(ctx), req.CompanyId)
	if err != nil {
		return nil, err
	}
	out := api.GetCompanyLinkedinNumber200JSONResponse{Kept: nullable.NewNullNullable[api.CompanyLinkedinNumber]()}
	if n != nil {
		out.Kept = nullable.NewNullableWithValue(linkedinNumberToAPI(*n))
	}
	return out, nil
}

// KeepCompanyLinkedinNumber handles PUT /v1/companies/{companyId}/linkedin-number.
func (h *HTTP) KeepCompanyLinkedinNumber(ctx context.Context, req api.KeepCompanyLinkedinNumberRequestObject) (api.KeepCompanyLinkedinNumberResponseObject, error) {
	name := ""
	if req.Body.LinkedinCompanyName != nil {
		name = *req.Body.LinkedinCompanyName
	}
	n, err := h.svc.KeepLinkedinNumber(ctx, authz.MustFromContext(ctx), req.CompanyId, req.Body.CompanyUrl, req.Body.LinkedinCompanyId, name)
	if err != nil {
		return nil, err
	}
	return api.KeepCompanyLinkedinNumber200JSONResponse(linkedinNumberToAPI(n)), nil
}

func linkedinNumberToAPI(n LinkedinNumber) api.CompanyLinkedinNumber {
	return api.CompanyLinkedinNumber{CompanyUrl: n.Page, LinkedinCompanyId: n.Number, LinkedinCompanyName: c.OrNull(n.Name),
		ReadAt: n.ReadAt, Due: n.Due(time.Now())}
}
