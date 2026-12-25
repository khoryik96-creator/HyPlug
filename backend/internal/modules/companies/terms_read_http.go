package companies

// HTTP handlers for Bola reading a client's terms of business (1.270.0).

import (
	"context"
	"encoding/json"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// ReadCompanyTerms handles POST /v1/companies/{companyId}/terms/readings.
func (h *HTTP) ReadCompanyTerms(ctx context.Context, req api.ReadCompanyTermsRequestObject) (api.ReadCompanyTermsResponseObject, error) {
	in, err := readForm(req.Body, h.maxUploadBytes, readsTerms)
	if err != nil {
		return nil, err
	}
	row, err := h.svc.ReadTerms(ctx, authz.MustFromContext(ctx), req.CompanyId, in)
	if err != nil {
		return nil, err
	}
	out, err := termsReadingToAPI(row)
	if err != nil {
		return nil, err
	}
	return api.ReadCompanyTerms201JSONResponse(out), nil
}

// GetCompanyTermsReading handles GET /v1/companies/{companyId}/terms/readings/{readingId}.
func (h *HTTP) GetCompanyTermsReading(ctx context.Context, req api.GetCompanyTermsReadingRequestObject) (api.GetCompanyTermsReadingResponseObject, error) {
	row, err := h.svc.TermsReading(ctx, authz.MustFromContext(ctx), req.CompanyId, req.ReadingId)
	if err != nil {
		return nil, err
	}
	out, err := termsReadingToAPI(row)
	if err != nil {
		return nil, err
	}
	return api.GetCompanyTermsReading200JSONResponse(out), nil
}

func termsReadingToAPI(row store.CompanyTermsReading) (api.CompanyTermsReading, error) {
	var read TermsRead
	if len(row.Result) > 0 {
		if err := json.Unmarshal(row.Result, &read); err != nil {
			return api.CompanyTermsReading{}, err
		}
	}
	out := api.CompanyTermsReading{
		Id: row.ID, CompanyId: row.CompanyID, Status: api.CompanyTermsReadingStatus(row.Status),
		Source: api.CompanyTermsReadingSource(row.Source), FileName: nullOf(row.FileName), Error: nullOf(row.Error), CreatedAt: row.CreatedAt,
		Tiers: TiersToAPI(read.Tiers), SalaryCurrency: nullOf(read.SalaryCurrency), Notes: nullOf(read.Notes),
		SignedOn: nullable.NewNullNullable[openapi_types.Date](), CheckThese: []string{},
	}
	if read.SignedOn != nil {
		out.SignedOn = nullable.NewNullableWithValue(openapi_types.Date{Time: *read.SignedOn})
	}
	if read.CheckThese != nil {
		out.CheckThese = read.CheckThese
	}
	return out, nil
}
