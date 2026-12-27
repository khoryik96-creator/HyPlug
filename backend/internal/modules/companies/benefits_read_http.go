package companies

// HTTP handlers for Bola reading a client's benefits (1.249.0).

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// ReadCompanyBenefits handles POST /v1/companies/{companyId}/benefits/readings.
func (h *HTTP) ReadCompanyBenefits(ctx context.Context, req api.ReadCompanyBenefitsRequestObject) (api.ReadCompanyBenefitsResponseObject, error) {
	in, err := readForm(req.Body, h.maxUploadBytes, readsBenefits)
	if err != nil {
		return nil, err
	}
	row, err := h.svc.ReadBenefits(ctx, authz.MustFromContext(ctx), req.CompanyId, in)
	if err != nil {
		return nil, err
	}
	out, err := readingToAPI(row)
	if err != nil {
		return nil, err
	}
	return api.ReadCompanyBenefits201JSONResponse(out), nil
}

// GetCompanyBenefitsReading handles GET /v1/companies/{companyId}/benefits/readings/{readingId}.
func (h *HTTP) GetCompanyBenefitsReading(ctx context.Context, req api.GetCompanyBenefitsReadingRequestObject) (api.GetCompanyBenefitsReadingResponseObject, error) {
	row, err := h.svc.BenefitsReading(ctx, authz.MustFromContext(ctx), req.CompanyId, req.ReadingId)
	if err != nil {
		return nil, err
	}
	out, err := readingToAPI(row)
	if err != nil {
		return nil, err
	}
	return api.GetCompanyBenefitsReading200JSONResponse(out), nil
}

// readForm reads the form of what Bola is to read: the pasted text, or a file.
func readForm(r *multipart.Reader, limit int64, of reads) (ReadInput, error) {
	var in ReadInput
	for {
		part, err := r.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return in, apperr.Validation(apperr.FieldErrors{{Field: "body", Message: "is not a valid multipart/form-data form"}})
		}
		switch part.FormName() {
		case "text":
			b, err := io.ReadAll(io.LimitReader(part, 4*ReadTextMax+1)) // up to 4 bytes a character
			if err != nil {
				return in, apperr.Validation(apperr.FieldErrors{{Field: "text", Message: "could not be read"}})
			}
			if len(b) > 4*ReadTextMax {
				return in, of.cannot("The text is too long for Bola to read at once: paste at most 60,000 characters.")
			}
			t := string(b)
			in.Text = &t
		case "file":
			in.FileName = part.FileName()
			if in.Data, err = io.ReadAll(io.LimitReader(part, limit+1)); err != nil {
				return in, apperr.Validation(apperr.FieldErrors{{Field: "file", Message: "could not be read"}})
			}
			if int64(len(in.Data)) > limit {
				return in, apperr.New(api.ErrorCodePAYLOADTOOLARGE, "The file is too large for Bola to read.")
			}
		default:
			return in, apperr.Validation(apperr.FieldErrors{{Field: part.FormName(), Message: "unexpected field"}})
		}
	}
	return in, nil
}

func readingToAPI(row store.CompanyBenefitReading) (api.CompanyBenefitsReading, error) {
	out := api.CompanyBenefitsReading{
		Id: row.ID, CompanyId: row.CompanyID, Status: api.CompanyBenefitsReadingStatus(row.Status),
		Source: api.CompanyBenefitsReadingSource(row.Source), FileName: nullOf(row.FileName), Error: nullOf(row.Error),
		Items: int(row.Items), CreatedAt: row.CreatedAt,
		Grades: []string{}, Benefits: []api.CompanyBenefitFound{}, PreOffer: []api.CompanyPreOfferFound{}, NotPlaced: []string{},
		CheckThese: []string{},
	}
	if len(row.Result) == 0 {
		return out, nil
	}
	var read BenefitsRead
	if err := json.Unmarshal(row.Result, &read); err != nil {
		return out, err
	}
	out.Found = read.Found()
	if read.Grades != nil {
		out.Grades = read.Grades
	}
	if read.NotPlaced != nil {
		out.NotPlaced = read.NotPlaced
	}
	if read.CheckThese != nil { // a reading kept before 1.254.1 has none
		out.CheckThese = read.CheckThese
	}
	for _, b := range read.Benefits {
		x := api.CompanyBenefitFound{Key: b.Key, Value: nullOf(b.Value), Remarks: nullOf(b.Remarks)}
		if len(b.ByGrade) > 0 {
			byGrade := make([]api.CompanyBenefitGrade, len(b.ByGrade))
			for i, g := range b.ByGrade {
				byGrade[i] = api.CompanyBenefitGrade(g)
			}
			x.ByGrade = &byGrade
		}
		out.Benefits = append(out.Benefits, x)
	}
	for _, s := range read.PreOffer {
		out.PreOffer = append(out.PreOffer, api.CompanyPreOfferFound{Key: s.Key, Applies: nullOf(s.Applies), Remarks: nullOf(s.Remarks)})
	}
	return out, nil
}
