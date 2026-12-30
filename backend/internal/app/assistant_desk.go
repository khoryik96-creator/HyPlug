package app

// What Bola reads (1.215.0): the recruiter's Today list, their open jobs (the
// agency's when they own none) with where the candidates are, and the
// candidates on them, from the modules that own them, in the caller's
// transaction (scoped to the user, so row-level security leaves out what they
// may not see), each part only with its permission.

import (
	"context"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// deskJobs is how many open jobs Bola reads (one more, to know there are more).
const deskJobs = 31

// calledByName is how many candidates, and how many contacts, are found by
// the names in one question.
const calledByName = 40

type assistantDesk struct{ m *Modules }

func (a assistantDesk) Desk(ctx context.Context, tx pgx.Tx, p authz.Principal) (assistant.Desk, error) {
	d := assistant.Desk{Names: map[string]string{}}
	if !p.Can(api.PermissionTodayRead) || a.m.Today == nil {
		d.NotRead = append(d.NotRead, "today")
	} else {
		items, err := a.m.Today.ItemsIn(ctx, tx, p)
		if err != nil {
			return d, err
		}
		for _, it := range items {
			var words []string
			for _, t := range it.Title {
				words = append(words, t.Text)
			}
			named := slices.Clone(it.People)
			if id := it.Refs.CandidateID; id != "" && !slices.Contains(named, id) {
				named = append([]string{id}, named...)
			}
			d.Today = append(d.Today, assistant.ToDo{Kind: it.Kind, Text: strings.Join(words, ""), Why: it.Why, Due: it.Due, CandidateIDs: named})
		}
	}
	if !p.Can(api.PermissionJobsRead) {
		d.NotRead = append(d.NotRead, "jobs")
		return d, a.todayNames(ctx, tx, &d)
	}
	open, err := a.m.Jobs.Open(ctx, tx, deskJobs, []string{p.UserID})
	if err == nil && len(open) == 0 {
		open, err = a.m.Jobs.Open(ctx, tx, deskJobs, nil) // they own none: the agency's
	}
	if err != nil {
		return d, err
	}
	ids, companyIDs := make([]string, len(open)), make([]string, len(open))
	for i, j := range open {
		ids[i], companyIDs[i] = j.ID, j.CompanyID
	}
	companies, err := a.m.Companies.Names(ctx, tx, companyIDs)
	if err != nil {
		return d, err
	}
	progress, err := a.m.Pipeline.ProgressOf(ctx, tx, ids)
	if err != nil {
		return d, err
	}
	byJob := make(map[string]pipeline.JobProgress, len(progress))
	for _, pr := range progress {
		byJob[pr.JobID] = pr
	}
	candidates := p.Can(api.PermissionCandidatesRead) && p.Can(api.PermissionPipelineRead)
	if !candidates {
		d.NotRead = append(d.NotRead, "candidates")
	}
	for _, j := range open {
		pr := byJob[j.ID]
		d.Jobs = append(d.Jobs, assistant.DeskJob{ID: j.ID, Title: j.Title, Company: companies[j.CompanyID], Opened: j.CreatedAt, Counts: pr.Counts, LastMoved: pr.LastMoved})
		if !candidates || len(d.Jobs) >= deskJobs {
			continue
		}
		apps, err := a.m.Pipeline.BriefsOf(ctx, tx, "", j.ID)
		if err != nil {
			return d, err
		}
		for _, b := range apps {
			if pipeline.IsClosed(b.Stage) {
				continue
			}
			d.Apps = append(d.Apps, assistant.DeskApp{CandidateID: b.CandidateID, JobID: j.ID, Stage: b.Stage, Since: b.StageChangedAt})
			d.Names[b.CandidateID] = b.CandidateName
		}
	}
	return d, a.todayNames(ctx, tx, &d)
}

// todayNames are the names of the Today list's candidates not on the jobs.
func (a assistantDesk) todayNames(ctx context.Context, tx pgx.Tx, d *assistant.Desk) error {
	var missing []string
	for _, t := range d.Today {
		for _, id := range t.CandidateIDs {
			if _, ok := d.Names[id]; id != "" && !ok && !slices.Contains(missing, id) {
				missing = append(missing, id)
			}
		}
	}
	if len(missing) == 0 {
		return nil
	}
	names, err := a.Names(ctx, tx, missing)
	for id, n := range names {
		d.Names[id] = n
	}
	return err
}

// byKind parts the ids of a chat's people: candidates and clients' contacts.
func byKind(ids []string) (candidateIDs, contactIDs []string) {
	for _, id := range ids {
		if strings.HasPrefix(id, "cont_") {
			contactIDs = append(contactIDs, id)
		} else {
			candidateIDs = append(candidateIDs, id)
		}
	}
	return candidateIDs, contactIDs
}

// Ways are how to reach them, as saved: a contact's mobile first (1.301.0).
func (a assistantDesk) Ways(ctx context.Context, tx pgx.Tx, ids []string) (map[string]assistant.Ways, error) {
	candidateIDs, contactIDs := byKind(ids)
	out := make(map[string]assistant.Ways, len(ids))
	if len(candidateIDs) > 0 {
		ways, err := a.m.Candidates.Ways(ctx, tx, candidateIDs)
		if err != nil {
			return nil, err
		}
		for id, w := range ways {
			out[id] = assistant.Ways(w)
		}
	}
	if len(contactIDs) > 0 {
		briefs, err := a.m.Contacts.Briefs(ctx, tx, contactIDs)
		if err != nil {
			return nil, err
		}
		for id, b := range briefs {
			var w assistant.Ways
			if b.Mobile != nil && *b.Mobile != "" {
				w.Phones = append(w.Phones, *b.Mobile+" (mobile)")
			}
			if b.Phone != nil && *b.Phone != "" {
				w.Phones = append(w.Phones, *b.Phone+" (office)")
			}
			if b.Email != nil && *b.Email != "" {
				w.Emails = append(w.Emails, *b.Email)
			}
			out[id] = w
		}
	}
	return out, nil
}

// Called are the candidates and contacts whose whole name is one of names
// (1.301.0): their names are taken out of what the AI reads.
func (a assistantDesk) Called(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error) {
	ids, err := a.m.Candidates.IDsByNames(ctx, tx, names, calledByName)
	if err != nil {
		return nil, err
	}
	contactIDs, err := a.m.Contacts.IDsByNames(ctx, tx, names, calledByName)
	if err != nil {
		return nil, err
	}
	return a.Names(ctx, tx, append(ids, contactIDs...))
}

// Written is Called for what people wrote (1.306.1): all whom it names are to
// be found, and one person of each name is enough to take the name out.
func (a assistantDesk) Written(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error) {
	ids, err := a.m.Candidates.IDsOfNames(ctx, tx, names)
	if err != nil {
		return nil, err
	}
	contactIDs, err := a.m.Contacts.IDsOfNames(ctx, tx, names)
	if err != nil {
		return nil, err
	}
	return a.Names(ctx, tx, append(ids, contactIDs...))
}

// Names are candidates' names, and those of clients' contacts (1.301.0).
func (a assistantDesk) Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	candidateIDs, contactIDs := byKind(ids)
	out := make(map[string]string, len(ids))
	if len(candidateIDs) > 0 {
		briefs, err := a.m.Candidates.Briefs(ctx, tx, candidateIDs)
		if err != nil {
			return nil, err
		}
		for id, b := range briefs {
			out[id] = b.Name
		}
	}
	if len(contactIDs) > 0 {
		briefs, err := a.m.Contacts.Briefs(ctx, tx, contactIDs)
		if err != nil {
			return nil, err
		}
		for id, b := range briefs {
			out[id] = b.Name
		}
	}
	return out, nil
}
