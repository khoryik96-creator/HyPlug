package app

// The JobAdder archive's view of other modules (1.193.0): Bring into HyPlug
// goes through the candidates module's one duplicate check, and keeps an
// archive person's résumés as CVs through the documents module; the import
// finds or makes companies and contacts, and makes jobs and placements,
// through their modules.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements"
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
		default: // any other refusal stops the bring-in
		}
	}
	return err == nil, undo, err
}

// jobadderClients finds or makes JobAdder's companies and contacts through
// the companies and contacts modules' duplicate rules.
type jobadderClients struct {
	co *companies.Module
	ct *contacts.Module
}

func (j jobadderClients) Company(ctx context.Context, tx pgx.Tx, in jobadder.CompanyIn) (string, string, error) {
	return j.co.ImportCompany(ctx, tx, companies.ImportedCompany{Name: in.Name, Website: in.Website, Phone: in.Phone, CreatedAt: in.CreatedAt})
}

func (j jobadderClients) Contact(ctx context.Context, tx pgx.Tx, in jobadder.ContactIn) (string, string, error) {
	return j.ct.ImportContact(ctx, tx, contacts.ImportedContact{CompanyID: in.CompanyID, FirstName: in.FirstName, LastName: in.LastName,
		Title: in.Title, Email: in.Email, Phone: in.Phone, Mobile: in.Mobile, CreatedAt: in.CreatedAt})
}

type jobadderJobs struct{ j *jobs.Module }

func (j jobadderJobs) ImportJob(ctx context.Context, tx pgx.Tx, id string, version int, in jobadder.JobIn) (string, int, bool, error) {
	return j.j.ImportJob(ctx, tx, id, version, jobs.ImportedJob{CompanyID: in.CompanyID, ContactID: in.ContactID, Title: in.Title,
		Status: in.Status, SourceStatus: in.SourceStatus, Location: in.Location, Description: in.Description, CreatedAt: in.CreatedAt})
}

type jobadderPlacements struct{ p *placements.Module }

func (j jobadderPlacements) ImportPlacement(ctx context.Context, tx pgx.Tx, id string, in jobadder.PlacementIn) (string, error) {
	m := in.Money
	out := placements.ImportedPlacement{JobID: in.JobID, PersonID: in.PersonID, CandidateName: in.CandidateName, SourceStatus: in.SourceStatus,
		Status: in.Status, StartDate: in.StartDate, EndDate: in.EndDate, GuaranteeDays: in.GuaranteeDays, JobTitle: in.JobTitle,
		CompanyName: in.CompanyName, JobType: in.JobType, CreatedAt: in.CreatedAt, FeeAmount: m.FeeAmount, FeePercent: m.FeePercent,
		FeeCurrency: m.FeeCurrency, SalaryAndFeeOK: m.SalaryAmount != nil || m.FeeAmount != nil}
	if m.SalaryAmount != nil {
		out.Salary = &placements.Salary{Amount: *m.SalaryAmount, Currency: *m.SalaryCurrency, Period: *m.SalaryPeriod}
	}
	return j.p.ImportPlacement(ctx, tx, id, out)
}

// placementArchive names imported placements' people from the archive.
type placementArchive struct{ a *jobadder.Module }

func (p placementArchive) People(ctx context.Context, tx pgx.Tx, ids []string) (map[string]placements.ArchivePerson, error) {
	named, err := p.a.People(ctx, tx, ids)
	out := make(map[string]placements.ArchivePerson, len(named))
	for id, n := range named {
		out[id] = placements.ArchivePerson{Name: n.Name, CandidateID: n.CandidateID}
	}
	return out, err
}
