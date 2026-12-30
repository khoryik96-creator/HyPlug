package app

// The Today list's names, and its Archive's: the user's tasks with what they
// are about, notes that tag them, and applications, candidates, jobs,
// contacts, automations and leads as the user may see them.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today"
)

func (a todaySources) Tasks(ctx context.Context, tx pgx.Tx, userID string) ([]today.Task, error) {
	rows, err := a.m.Automations.OpenTasks(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	return a.namedTasks(ctx, tx, rows)
}

func (a todaySources) TasksByID(ctx context.Context, tx pgx.Tx, userID string, ids []string) ([]today.Task, error) {
	rows, err := a.m.Automations.TasksByID(ctx, tx, userID, ids)
	if err != nil {
		return nil, err
	}
	return a.namedTasks(ctx, tx, rows)
}

func (a todaySources) namedTasks(ctx context.Context, tx pgx.Tx, rows []automations.DueTask) ([]today.Task, error) {
	if len(rows) == 0 {
		return nil, nil
	}
	ids := map[string][]string{}
	for _, r := range rows {
		if r.SubjectType != nil && r.SubjectID != nil {
			ids[*r.SubjectType] = append(ids[*r.SubjectType], *r.SubjectID)
		}
	}
	names := map[string]map[string]string{}
	if len(ids) > 0 {
		var err error
		if names, err = notificationSources(a).recordNames(ctx, tx, ids); err != nil {
			return nil, err
		}
	}
	out := make([]today.Task, len(rows))
	for i, r := range rows {
		out[i] = today.Task{ID: r.ID, Title: r.Title, DueOn: r.DueOn, ApplicationID: deref(r.ApplicationID), Done: r.Done, Unlinked: r.Unlinked}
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
			OwnerID: deref(b.OwnerID), Ended: b.Status == "filled" || b.Status == "closed"}
	}
	return out, nil
}

// Tags is what some notes that tag the user (themselves, or in a reply) are
// on, named as they may see it.
func (a todaySources) Tags(ctx context.Context, tx pgx.Tx, userID string, noteIDs []string) ([]today.Mention, error) {
	rows, err := a.m.Notes.Tagging(ctx, tx, userID, noteIDs)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	ids := map[string][]string{}
	for _, r := range rows {
		ids[r.SubjectType] = append(ids[r.SubjectType], r.SubjectID)
	}
	names, err := notificationSources(a).recordNames(ctx, tx, ids)
	out := make([]today.Mention, 0, len(rows))
	for _, r := range rows {
		if name, ok := names[r.SubjectType][r.SubjectID]; ok {
			out = append(out, today.Mention{NoteID: r.NoteID, ReplyID: r.ReplyID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, SubjectName: name,
				AuthorName: r.AuthorName, Yourself: r.Yourself})
		}
	}
	return out, err
}

// People names candidates, each by the id asked for: one merged into
// another in the last 30 days is the one kept.
func (a todaySources) People(ctx context.Context, tx pgx.Tx, ids []string) (map[string]today.Named, error) {
	out := map[string]today.Named{}
	if len(ids) == 0 {
		return out, nil
	}
	kept, err := a.m.Candidates.KeptOf(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	now := make([]string, len(ids))
	for i, id := range ids {
		now[i] = id
		if to, ok := kept[id]; ok {
			now[i] = to
		}
	}
	briefs, err := a.m.Candidates.Briefs(ctx, tx, now)
	for i, id := range ids {
		if b, ok := briefs[now[i]]; ok {
			out[id] = today.Named{ID: now[i], Name: b.Name}
		}
	}
	return out, err
}

func (a todaySources) AutomationNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	return a.m.Automations.Names(ctx, tx, ids)
}

func (a todaySources) LeadNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	return a.m.Leads.Names(ctx, tx, ids)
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
