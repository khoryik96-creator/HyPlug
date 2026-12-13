package app

// The JobAdder archive's view of other modules (1.193.0): Bring into HyPlug
// goes through the candidates module's one duplicate check, and keeps an
// archive person's résumés as CVs through the documents module.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type jobadderCandidates struct{ c *candidates.Module }

func (j jobadderCandidates) BringIn(ctx context.Context, tx pgx.Tx, p authz.Principal, in jobadder.Incoming) (jobadder.Brought, error) {
	b, err := j.c.BringIn(ctx, tx, p, candidates.Archived{FirstName: in.FirstName, LastName: in.LastName, Email: in.Email,
		Phone: in.Phone, AltPhone: in.AltPhone, LinkedinURL: in.LinkedinURL, CurrentTitle: in.CurrentTitle,
		CurrentCompany: in.CurrentCompany, Location: in.Location})
	return jobadder.Brought{CandidateID: b.CandidateID, Joined: b.Joined, By: b.By, Filled: b.Filled}, err
}

type jobadderDocuments struct{ d *documents.Module }

// AddCV keeps a file as one of the candidate's CVs; one the profile has no
// room for, of a kind HyPlug does not take, too large to upload, or with a
// virus in it stays on the archive page (added is false).
func (j jobadderDocuments) AddCV(ctx context.Context, tx pgx.Tx, tenantID, candidateID, fileName string, data []byte) (bool, func(), error) {
	if int64(len(data)) > j.d.MaxUploadBytes() {
		return false, nil, nil
	}
	_, undo, err := j.d.AddFileAs(ctx, tx, tenantID, candidateID, "original", fileName, data)
	var e *apperr.Error
	if errors.As(err, &e) {
		switch e.Code {
		case api.ErrorCodeDOCUMENTLIMIT, api.ErrorCodeFILELIMIT, api.ErrorCodeUNSUPPORTEDMEDIATYPE, api.ErrorCodeFILEINFECTED:
			return false, undo, nil
		}
	}
	return err == nil, undo, err
}
