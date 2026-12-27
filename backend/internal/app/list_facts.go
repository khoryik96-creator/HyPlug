package app

// What the lists of candidates, contacts and companies say beside each row
// (1.287.0): when someone was last in touch (notes), and a company's jobs,
// placements and job ads (companies).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// reached is what the notes do not say of being in touch.
type reached struct {
	folderRecords // which records the user may see
	m             *Modules
}

func (r reached) Emailed(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) (map[string]time.Time, error) {
	if subjectType == "contact" {
		return r.m.Emails.LastSentToContacts(ctx, tx, ids)
	}
	now, err := r.m.Candidates.NowOf(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	addresses := make(map[string][]string, len(now))
	for id, n := range now {
		addresses[id] = n.Emails
	}
	return r.m.Emails.LastSentTo(ctx, tx, addresses)
}

func (r reached) ContactsOf(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string]string, error) {
	return r.m.Contacts.OfCompanies(ctx, tx, companyIDs)
}

// dealings is what other modules know of companies.
type dealings struct{ m *Modules }

func (d dealings) OpenJobs(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string][]string, error) {
	open, err := d.m.Jobs.OpenOfCompanies(ctx, tx, companyIDs)
	out := make(map[string][]string, len(open))
	for id, jobs := range open {
		for _, j := range jobs {
			out[id] = append(out[id], j.Title)
		}
	}
	return out, err
}

func (d dealings) Placed(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string]int, error) {
	out := map[string]int{}
	jobs, err := d.m.Jobs.OfCompanies(ctx, tx, companyIDs)
	if err != nil || len(jobs) == 0 {
		return out, err
	}
	jobIDs := keysOf(jobs)
	placed, err := d.m.Pipeline.PlacedByJob(ctx, tx, jobIDs)
	if err != nil {
		return nil, err
	}
	applications, imported, err := d.m.Placements.Standing(ctx, tx, keysOf(placed), jobIDs)
	if err != nil {
		return nil, err
	}
	for _, id := range applications {
		out[jobs[placed[id]]]++
	}
	for _, id := range imported {
		out[jobs[id]]++
	}
	return out, nil
}

func (d dealings) AdsOut(ctx context.Context, tx pgx.Tx, names map[string]string) (map[string]int, error) {
	return d.m.Leads.AdsOut(ctx, tx, names)
}

func keysOf[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
