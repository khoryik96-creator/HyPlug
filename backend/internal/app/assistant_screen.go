package app

// Bola sees the page you are on (1.224.0): the job, company or contact whose
// page is open in HyPlug, read as the user may see it, in the caller's
// transaction. A job (jobs module, without its salary) with the candidates
// still in its running (pipeline module, with candidates:read and
// pipeline:read); a company's name and what it does (companies module); a
// contact's job title and company (contacts module). A record removed, or
// one the user may not see, is as if nothing were open.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

type assistantScreen struct{ m *Modules }

func (a assistantScreen) Screen(ctx context.Context, tx pgx.Tx, p authz.Principal, s assistant.Screen) (*assistant.OnScreen, error) {
	out := &assistant.OnScreen{Type: s.Type, Names: map[string]string{}}
	switch s.Type {
	case assistant.ScreenJob:
		if !p.Can(api.PermissionJobsRead) {
			out.NotRead = true
			return out, nil
		}
		j, err := assistantJobs{a.m.Jobs}.ForAssistant(ctx, tx, p, s.ID)
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
			return nil, nil //nolint:nilnil // a job removed, or one the user may not see: nothing open
		}
		if err != nil {
			return nil, err
		}
		out.Job = &j
		if !p.Can(api.PermissionCandidatesRead) || !p.Can(api.PermissionPipelineRead) {
			out.NoApps = true
			return out, nil
		}
		apps, err := a.m.Pipeline.BriefsOf(ctx, tx, "", j.ID)
		if err != nil {
			return nil, err
		}
		for _, b := range apps {
			if pipeline.IsClosed(b.Stage) {
				continue
			}
			out.Apps = append(out.Apps, assistant.DeskApp{CandidateID: b.CandidateID, JobID: j.ID, Stage: b.Stage, Since: b.StageChangedAt})
			out.Names[b.CandidateID] = b.CandidateName
		}
		return out, nil
	case assistant.ScreenCompany:
		if !p.Can(api.PermissionCompaniesRead) {
			out.NotRead = true
			return out, nil
		}
		return a.company(ctx, tx, out, s.ID)
	case assistant.ScreenContact:
		if !p.Can(api.PermissionContactsRead) {
			out.NotRead = true
			return out, nil
		}
		briefs, err := a.m.Contacts.Briefs(ctx, tx, []string{s.ID})
		if err != nil {
			return nil, err
		}
		c, ok := briefs[s.ID]
		if !ok {
			return nil, nil //nolint:nilnil // a contact removed, or one the user may not see: nothing open
		}
		out.ContactID, out.Title = s.ID, c.Title // never their name or contact details
		out.Names[s.ID] = c.Name
		if !p.Can(api.PermissionCompaniesRead) {
			out.CompanyID = c.CompanyID // what the agency did for them is still read, as the jobs show it
			return out, nil
		}
		on, err := a.company(ctx, tx, out, c.CompanyID)
		if on == nil && err == nil {
			out.CompanyID = c.CompanyID
			return out, nil
		}
		return on, err
	}
	return nil, nil //nolint:nilnil // a page Bola does not read
}

// company reads a company's name and what it does onto out (nil: none such).
func (a assistantScreen) company(ctx context.Context, tx pgx.Tx, out *assistant.OnScreen, id string) (*assistant.OnScreen, error) {
	c, err := a.m.Companies.ProfileOf(ctx, tx, id)
	if database.IsNoRows(err) {
		return nil, nil //nolint:nilnil // a company removed, or one the user may not see
	}
	if err != nil {
		return nil, err
	}
	out.CompanyID, out.Company, out.Industry, out.About = id, c.Name, c.Industry, c.About
	return out, nil
}
