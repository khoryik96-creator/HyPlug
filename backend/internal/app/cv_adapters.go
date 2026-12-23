package app

// Adapters giving the cvformats module candidates and applications, in its
// own types.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

type cvCandidates struct{ candidates *candidates.Module }

func (a cvCandidates) ForCV(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (cvformats.Candidate, error) {
	v, err := a.candidates.ViewIn(ctx, tx, p, id)
	if err != nil {
		return cvformats.Candidate{}, err
	}
	pr := v.Profile
	c := cvformats.Candidate{
		ID: v.ID, FirstName: pr.FirstName, LastName: pr.LastName, Email: pr.Email, Phone: pr.Phone, AltEmail: pr.AltEmail, AltPhone: pr.AltPhone, LinkedIn: pr.LinkedinURL, Nationality: pr.Nationality,
		Location: pr.Location, CurrentTitle: pr.CurrentTitle, CurrentCompany: pr.CurrentCompany, Skills: pr.Skills,
	}
	if n := pr.NoticePeriod; n != nil {
		c.NoticeValue, c.NoticeUnit = &n.Value, n.Unit
	}
	if w := pr.WorkAuthorization; w != nil {
		c.WorkAuthorization, c.WorkAuthorizationBasis = &w.Status, w.Basis
	}
	for _, j := range v.History.Work {
		c.Work = append(c.Work, cvformats.Job{Title: j.Title, Company: j.Company, StartDate: j.StartDate, EndDate: j.EndDate, Current: j.Current, Description: j.Description})
	}
	for _, q := range v.History.Education {
		c.Education = append(c.Education, cvformats.Qualification{Qualification: q.Qualification, Institution: q.Institution, EndYear: q.EndYear})
	}
	if comp := v.Compensation; comp != nil { // only there when the user may see salary
		if s := comp.Current; s != nil {
			c.CurrentSalary = &cvformats.Salary{Min: s.Amount, Currency: s.Currency, Period: s.Period}
		}
		if s := comp.Expected; s != nil {
			c.ExpectedSalary = &cvformats.Salary{Min: s.Min, Max: s.Max, Currency: s.Currency, Period: s.Period}
		}
	}
	return c, nil
}

func (a cvCandidates) Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	return privacyCandidates(a).Names(ctx, tx, ids)
}

type cvApplications struct{ pipeline *pipeline.Module }

func (a cvApplications) Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]cvformats.Application, error) {
	briefs, err := a.pipeline.Briefs(ctx, tx, ids)
	out := make(map[string]cvformats.Application, len(briefs))
	for id, b := range briefs {
		out[id] = cvformats.Application{CandidateID: b.CandidateID, JobTitle: b.JobTitle, CompanyName: b.CompanyName}
	}
	return out, err
}

// cvFiles gives cvformats a document's file, to check it before it goes to a
// client (documents module).
type cvFiles struct{ documents *documents.Module }

func (a cvFiles) CandidateCVs(ctx context.Context, tx pgx.Tx, candidateID, onlyID string) ([]cvformats.CandidateCV, error) {
	cvs, err := a.documents.CVsForClient(ctx, tx, candidateID, onlyID)
	out := make([]cvformats.CandidateCV, len(cvs))
	for i, d := range cvs {
		out[i] = cvformats.CandidateCV{
			ID: d.ID, Source: d.Source, FileName: d.FileName, ContentType: d.ContentType, PdfStatus: d.PdfStatus, Main: d.Main, CreatedAt: d.CreatedAt,
			Text: d.Text, ReadWhole: d.ReadWhole, File: d.File,
		}
	}
	return out, err
}

func (a cvFiles) ContactsInOwnCVs(ctx context.Context, tx pgx.Tx, candidateID string) ([]cvformats.Contact, error) {
	found, err := a.documents.ContactsInOwnCVs(ctx, tx, candidateID)
	out := make([]cvformats.Contact, len(found))
	for i, c := range found {
		out[i] = cvformats.Contact(c)
	}
	return out, err
}

func (a cvFiles) FormattedFile(ctx context.Context, tx pgx.Tx, id string) (cvformats.FormattedFile, error) {
	d, data, err := a.documents.CVFile(ctx, tx, id, false)
	return cvformats.FormattedFile{CandidateID: d.CandidateID, Source: d.Source, FileName: d.FileName, Data: data}, err
}

func (a cvFiles) FormattedOwner(ctx context.Context, tx pgx.Tx, id string) (string, string, error) {
	return a.documents.DocumentOwner(ctx, tx, id)
}

func (a cvFiles) FormattedCVsAfter(ctx context.Context, tx pgx.Tx, after string, limit int) ([]cvformats.MadeCV, error) {
	cvs, err := a.documents.FormattedCVsAfter(ctx, tx, after, limit)
	return madeCVs(cvs), err
}

func (a cvFiles) FormattedCVs(ctx context.Context, tx pgx.Tx, ids []string) ([]cvformats.MadeCV, error) {
	cvs, err := a.documents.FormattedCVs(ctx, tx, ids)
	return madeCVs(cvs), err
}

func madeCVs(cvs []documents.MadeCV) []cvformats.MadeCV {
	out := make([]cvformats.MadeCV, len(cvs))
	for i, d := range cvs {
		out[i] = cvformats.MadeCV{
			CandidateCV: cvformats.CandidateCV{ID: d.ID, Source: d.Source, FileName: d.FileName, ContentType: d.ContentType, Text: d.Text, File: d.File},
			CandidateID: d.CandidateID, CreatedBy: d.CreatedBy, BinnedAt: d.BinnedAt, MadeAt: d.MadeAt, Until: d.Until, Sizes: d.Sizes, PDF: d.PDF,
		}
	}
	return out
}

func (a cvFiles) StillThere(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error) {
	names, err := a.documents.CVNames(ctx, tx, ids)
	out := make(map[string]bool, len(names))
	for id := range names {
		out[id] = true
	}
	return out, err
}

// cvSources gives cvformats a CV to format CV Studio's way (documents module).
type cvSources struct{ documents *documents.Module }

func (a cvSources) NewestCV(ctx context.Context, tx pgx.Tx, candidateID string, contentTypes []string) (string, error) {
	return a.documents.NewestCVOf(ctx, tx, candidateID, contentTypes)
}

func (a cvSources) SourceCV(ctx context.Context, tx pgx.Tx, id string) (cvformats.SourceCV, string, error) {
	d, url, err := a.documents.SourceCV(ctx, tx, id)
	return cvformats.SourceCV{ID: d.ID, CandidateID: d.CandidateID, Source: d.Source, FileName: d.FileName,
		ContentType: d.ContentType, SizeBytes: d.SizeBytes}, url, err
}

// remakePDFs has the previews of formatted CVs made again where they may
// leave part of the CV out, at every company in use (with or without a job
// open). It returns how many; one company's trouble does not stop the others.
func remakePDFs(ctx context.Context, db jobqueue.Querier, m *Modules) (int, error) {
	tenants, err := jobqueue.Tenants(ctx, db)
	if err != nil {
		return 0, err
	}
	queued := 0
	var failed error
	for _, id := range tenants {
		n, err := m.Cvformats.RemakePDFs(ctx, id)
		if err != nil {
			failed = errors.Join(failed, err)
			continue
		}
		queued += n
	}
	return queued, failed
}
