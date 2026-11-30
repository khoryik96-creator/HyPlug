package app

// Names for what users' activity was about (reports: the list behind an
// activity number): candidates, contacts, companies and jobs, and the
// candidate and job of applications, as the user may see them.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports"
)

type reportRecords struct {
	pipeline   *pipeline.Module
	candidates *candidates.Module
	contacts   *contacts.Module
	companies  *companies.Module
	jobs       *jobs.Module
}

func (a reportRecords) Applications(ctx context.Context, tx pgx.Tx, ids []string) (map[string]reports.Linked, error) {
	links, err := a.pipeline.Links(ctx, tx, ids)
	out := make(map[string]reports.Linked, len(links))
	for id, l := range links {
		out[id] = reports.Linked{CandidateID: l.CandidateID, JobID: l.JobID}
	}
	return out, err
}

func (a reportRecords) Names(ctx context.Context, tx pgx.Tx, refs []reports.Ref) (map[reports.Ref]reports.Record, error) {
	ids := map[string][]string{}
	for _, r := range refs {
		ids[r.Type] = append(ids[r.Type], r.ID)
	}
	out := map[reports.Ref]reports.Record{}
	add := func(kind, id, name string, detail *string) {
		ref := reports.Ref{Type: kind, ID: id}
		out[ref] = reports.Record{Ref: ref, Name: name, Detail: detail}
	}
	people, err := a.candidates.Briefs(ctx, tx, ids["candidate"])
	if err != nil {
		return nil, err
	}
	for id, b := range people {
		add("candidate", id, b.Name, b.CurrentTitle)
	}
	contacts, err := a.contacts.Briefs(ctx, tx, ids["contact"])
	if err != nil {
		return nil, err
	}
	jobs, err := a.jobs.Briefs(ctx, tx, ids["job"])
	if err != nil {
		return nil, err
	}
	companyIDs := ids["company"]
	for _, c := range contacts {
		companyIDs = append(companyIDs, c.CompanyID)
	}
	for _, j := range jobs {
		companyIDs = append(companyIDs, j.CompanyID)
	}
	companyNames, err := a.companies.Names(ctx, tx, companyIDs)
	if err != nil {
		return nil, err
	}
	of := func(companyID string) *string {
		if n, ok := companyNames[companyID]; ok {
			return &n
		}
		return nil
	}
	for id, c := range contacts {
		add("contact", id, c.Name, of(c.CompanyID))
	}
	for id, j := range jobs {
		add("job", id, j.Title, of(j.CompanyID))
	}
	for _, id := range ids["company"] {
		if n, ok := companyNames[id]; ok {
			add("company", id, n, nil)
		}
	}
	return out, nil
}
