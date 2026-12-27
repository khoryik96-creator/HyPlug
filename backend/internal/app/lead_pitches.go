package app

// Pitching candidates to companies that are hiring (leads, 1.281.0): what
// the other modules know of the candidates, the companies and whom they
// belong to.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type leadPitches struct{ m *Modules }

func (a leadPitches) CompaniesNamed(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error) {
	return a.m.Companies.OfNames(ctx, tx, names)
}

// Standings: who works at the lead's company, was on one of its jobs (the
// company linked to the lead, or one of its name), is placed or not looking.
func (a leadPitches) Standings(ctx context.Context, tx pgx.Tx, to []leads.PitchTo) (map[string]map[string]leads.Standing, error) {
	out := make(map[string]map[string]leads.Standing, len(to))
	var ids []string
	for _, t := range to {
		ids = append(ids, t.Candidates...)
	}
	if len(ids) == 0 {
		return out, nil
	}
	now, err := a.m.Candidates.NowOf(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	_, placedAt, err := a.m.placedAt(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	seenBy, err := a.companiesOf(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	for _, t := range to {
		out[t.LeadID] = make(map[string]leads.Standing, len(t.Candidates))
		for _, id := range t.Candidates {
			n := now[id]
			st := leads.Standing{WorksThere: worksAtAny(n, []string{t.Company}), Placed: n.Availability == "placed" || worksAtAny(n, placedAt[id]),
				NotLooking: n.Availability == "not_looking"}
			for company, name := range seenBy[id] {
				st.OnTheirJob = st.OnTheirJob || (t.CompanyID != nil && *t.CompanyID == company) || contacts.SameCompany(name, t.Company)
			}
			out[t.LeadID][id] = st
		}
	}
	return out, nil
}

// companiesOf is the companies whose jobs each candidate is or was on, by id, named.
func (a leadPitches) companiesOf(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]map[string]string, error) {
	on, err := a.m.Pipeline.ApplicationsOf(ctx, tx, candidateIDs, nil)
	if err != nil {
		return nil, err
	}
	jobIDs := make([]string, len(on))
	for i, l := range on {
		jobIDs[i] = l.JobID
	}
	jobs, err := a.m.Jobs.Briefs(ctx, tx, jobIDs)
	if err != nil {
		return nil, err
	}
	companyIDs := make([]string, 0, len(jobs))
	for _, j := range jobs {
		companyIDs = append(companyIDs, j.CompanyID)
	}
	names, err := a.m.Companies.Names(ctx, tx, companyIDs)
	if err != nil {
		return nil, err
	}
	out := map[string]map[string]string{}
	for _, l := range on {
		company := jobs[l.JobID].CompanyID
		if company == "" {
			continue
		}
		if out[l.CandidateID] == nil {
			out[l.CandidateID] = map[string]string{}
		}
		out[l.CandidateID][company] = names[company]
	}
	return out, nil
}

func (a leadPitches) JobsOpen(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string][]leads.CompanyJob, error) {
	open, err := a.m.Jobs.OpenOfCompanies(ctx, tx, companyIDs)
	out := make(map[string][]leads.CompanyJob, len(open))
	for id, jobs := range open {
		for _, j := range jobs {
			out[id] = append(out[id], leads.CompanyJob{ID: j.ID, Title: j.Title})
		}
	}
	return out, err
}

func (a leadPitches) LooksAfter(ctx context.Context, tx pgx.Tx, companyID *string, candidateIDs []string) ([]string, error) {
	var out []string
	if companyID != nil {
		owner, err := a.m.Companies.OwnerOf(ctx, tx, *companyID)
		if err != nil {
			return nil, err
		}
		if owner != "" {
			out = append(out, owner)
		}
	}
	now, err := a.m.Candidates.NowOf(ctx, tx, candidateIDs)
	for _, id := range candidateIDs {
		if owner := now[id].OwnerID; owner != "" {
			out = append(out, owner)
		}
	}
	return out, err
}

func (a leadPitches) ActAs(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error) {
	return a.m.Identity.PrincipalFor(ctx, tx, userID)
}

func (a leadPitches) UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	return a.m.Identity.UserNames(ctx, tx, ids)
}

func (a leadPitches) Person(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (leads.PitchPerson, error) {
	v, err := a.m.Candidates.ViewIn(ctx, tx, p, candidateID)
	if err != nil {
		return leads.PitchPerson{}, err
	}
	who := v.Profile
	out := leads.PitchPerson{Title: deref(who.CurrentTitle), Employer: deref(who.CurrentCompany), Place: deref(who.Location), Skills: who.Skills}
	if n := who.NoticePeriod; n != nil {
		out.Notice = &leads.Notice{Value: n.Value, Unit: n.Unit}
	}
	return out, nil
}

// LeadPitches is the ads of companies that are hiring the user was told of,
// each with who can be pitched for it as things stand (the Today list's rows).
func (a todaySources) LeadPitches(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]today.LeadPitch, error) {
	told, err := a.m.Leads.PitchesFor(ctx, tx, p)
	out := make([]today.LeadPitch, len(told))
	for i, t := range told {
		out[i] = today.LeadPitch{LeadID: t.LeadID, Title: t.Title, CompanyName: t.CompanyName, CompanyID: deref(t.CompanyID), Of: t.Of,
			Client: t.Client, PostedDays: t.PostedDays, ToldAt: t.ToldAt, People: make([]today.Named, len(t.People))}
		for k, c := range t.People {
			out[i].People[k] = today.Named(c)
		}
	}
	return out, err
}

// findForFreshLeads queues finding the candidates of every agency's fresh
// leads (the worker's hourly upkeep), and returns how many leads. One
// agency's trouble does not keep the others waiting.
func findForFreshLeads(ctx context.Context, m *Modules) (int, error) {
	tenants, err := m.Leads.FreshTenants(ctx)
	queued := 0
	for _, id := range tenants {
		n, failed := m.Leads.FindForFresh(ctx, id)
		queued += n
		err = errors.Join(err, failed)
	}
	return queued, err
}
