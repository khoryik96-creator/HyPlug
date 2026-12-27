package app

// What the lists' filters of 1.288.0 find in other modules: candidates on a
// job now, contacts whose company has open jobs, and whom someone was in
// touch with lately. (Companies that hire elsewhere: companies, by its
// dealings.) Each is refused to those who may not read it.

import (
	"context"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/listfilter"
)

func filterLists(m *Modules) {
	m.Candidates.NarrowWith(m.onJob, m.inTouch("candidate"))
	m.Contacts.NarrowWith(m.companiesHiring, m.inTouch("contact"))
	m.Companies.NarrowWith(m.inTouch("company"))
}

// inTouch finds whom of a list someone was in touch with since a moment.
func (m *Modules) inTouch(subjectType string) listfilter.InTouch {
	return func(ctx context.Context, tx pgx.Tx, p authz.Principal, since time.Time) ([]string, error) {
		if err := listfilter.Needs(p, "quietDays", "needs a role that may read notes", api.PermissionNotesRead); err != nil {
			return nil, err
		}
		return m.Notes.InTouchSince(ctx, tx, p, subjectType, since)
	}
}

func (m *Modules) onJob(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]string, error) {
	if err := listfilter.Needs(p, "onJob", "needs a role that may see jobs and their candidates", api.PermissionJobsRead, api.PermissionPipelineRead); err != nil {
		return nil, err
	}
	live, err := m.Jobs.Live(ctx, tx)
	if err != nil {
		return nil, err
	}
	return m.Pipeline.InProgress(ctx, tx, keysOf(live))
}

func (m *Modules) companiesHiring(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]string, error) {
	if err := listfilter.Needs(p, "withOpenJobs", "needs a role that may see jobs", api.PermissionJobsRead); err != nil {
		return nil, err
	}
	live, err := m.Jobs.Live(ctx, tx)
	companies := slices.Sorted(maps.Values(live))
	return slices.Compact(companies), err
}

func (r reached) EmailedSince(ctx context.Context, tx pgx.Tx, subjectType string, since time.Time) ([]string, error) {
	sent := r.m.Emails.SentAbout
	if subjectType == "contact" {
		sent = r.m.Emails.SentToContacts
	}
	ids, err := sent(ctx, tx, since)
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	last, err := r.Emailed(ctx, tx, subjectType, ids) // those the emails reached
	out := make([]string, 0, len(last))
	for id, at := range last {
		if !at.Before(since) {
			out = append(out, id)
		}
	}
	return out, err
}

func (r reached) CompaniesOf(ctx context.Context, tx pgx.Tx, contactIDs []string) ([]string, error) {
	people, err := r.m.Contacts.Briefs(ctx, tx, contactIDs)
	out := make([]string, 0, len(people))
	for _, c := range people {
		out = append(out, c.CompanyID)
	}
	return out, err
}
