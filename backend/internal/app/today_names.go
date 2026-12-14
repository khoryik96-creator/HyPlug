package app

// The Today list's names: the user's tasks with what they are about, and
// applications, jobs and contacts as the user may see them.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today"
)

func (a todaySources) Tasks(ctx context.Context, tx pgx.Tx, userID string) ([]today.Task, error) {
	rows, err := a.m.Automations.OpenTasks(ctx, tx, userID)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	ids := map[string][]string{}
	for _, r := range rows {
		if r.SubjectType != nil && r.SubjectID != nil {
			ids[*r.SubjectType] = append(ids[*r.SubjectType], *r.SubjectID)
		}
	}
	names := map[string]map[string]string{}
	if len(ids) > 0 {
		if names, err = notificationSources(a).recordNames(ctx, tx, ids); err != nil {
			return nil, err
		}
	}
	out := make([]today.Task, len(rows))
	for i, r := range rows {
		out[i] = today.Task{ID: r.ID, Title: r.Title, DueOn: r.DueOn, ApplicationID: deref(r.ApplicationID)}
		if r.NoteID != nil && r.SubjectType != nil && r.SubjectID != nil { // a note's reminder, named as the user may see its record
			out[i].NoteID, out[i].SubjectType, out[i].SubjectID = *r.NoteID, *r.SubjectType, *r.SubjectID
			out[i].SubjectName = names[*r.SubjectType][*r.SubjectID]
		}
	}
	return out, nil
}

// Applications names applications, with the candidate's first name (for
// "Call Nurul").
func (a todaySources) Applications(ctx context.Context, tx pgx.Tx, ids []string) (map[string]today.Application, error) {
	out := map[string]today.Application{}
	if len(ids) == 0 {
		return out, nil
	}
	briefs, err := a.m.Pipeline.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	people := make([]string, 0, len(briefs))
	for _, b := range briefs {
		people = append(people, b.CandidateID)
	}
	candidates, err := a.m.Candidates.Briefs(ctx, tx, people)
	if err != nil {
		return nil, err
	}
	for id, b := range briefs {
		c, ok := candidates[b.CandidateID]
		if b.ID == "" || !ok { // a candidate the user does not see
			continue
		}
		first := c.FirstName
		if first == "" {
			first = b.CandidateName
		}
		out[id] = today.Application{ID: b.ID, Stage: b.Stage, CandidateID: b.CandidateID, CandidateName: b.CandidateName, FirstName: first,
			JobID: b.JobID, JobTitle: b.JobTitle, CompanyID: b.CompanyID, Company: b.CompanyName, Version: b.Version, StageChangedAt: b.StageChangedAt}
	}
	return out, nil
}

func (a todaySources) Jobs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]today.Job, error) {
	out := map[string]today.Job{}
	if len(ids) == 0 {
		return out, nil
	}
	briefs, err := a.m.Jobs.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	companies := make([]string, 0, len(briefs))
	for _, b := range briefs {
		companies = append(companies, b.CompanyID)
	}
	names, err := a.m.Companies.Names(ctx, tx, companies)
	if err != nil {
		return nil, err
	}
	for id, b := range briefs {
		out[id] = today.Job{ID: id, Title: b.Title, CompanyID: b.CompanyID, Company: names[b.CompanyID], ContactID: deref(b.ContactID),
			OwnerID: deref(b.OwnerID)}
	}
	return out, nil
}

func (a todaySources) Contacts(ctx context.Context, tx pgx.Tx, ids []string) (map[string]today.Contact, error) {
	out := map[string]today.Contact{}
	if len(ids) == 0 {
		return out, nil
	}
	briefs, err := a.m.Contacts.Briefs(ctx, tx, ids)
	for id, b := range briefs {
		out[id] = today.Contact{ID: id, Name: b.Name, Email: deref(b.Email)}
	}
	return out, err
}

func (a todaySources) ContactsByEmail(ctx context.Context, tx pgx.Tx, addresses []string) (map[string]string, error) {
	out := map[string]string{}
	for _, address := range addresses { // one by one: which address found which contact
		if _, done := out[address]; done {
			continue
		}
		found, err := a.m.Contacts.IDsByEmails(ctx, tx, []string{address})
		if err != nil {
			return nil, err
		}
		if len(found) > 0 {
			out[address] = found[0]
		}
	}
	return out, nil
}
