package app

// Who is worth a call again for a job (matching, 1.278.0): what the other
// modules know of candidates' work now, and of who last dealt with them.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
)

type matchingPast struct{ m *Modules }

// Of reads it as the user may: the caller checks that they read notes and
// emails, or someone called yesterday would count as never called.
func (a matchingPast) Of(ctx context.Context, tx pgx.Tx, client string, ids []string) (map[string]matching.Past, error) {
	if len(ids) == 0 {
		return map[string]matching.Past{}, nil
	}
	now, err := a.m.Candidates.NowOf(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	addresses := make(map[string][]string, len(now))
	for id, n := range now {
		addresses[id] = n.Emails
	}
	noted, err := a.m.Notes.LastContacts(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	emailed, err := a.m.Emails.LastSentTo(ctx, tx, addresses)
	if err != nil {
		return nil, err
	}
	moved, err := a.m.Pipeline.LastMoved(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	cvs, err := a.m.Documents.CVsAdded(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	archive, err := a.m.Jobadder.InArchive(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	var people []string
	for _, brought := range archive {
		for _, b := range brought {
			people = append(people, b.PersonID)
		}
	}
	placedAt, err := a.m.Placements.ImportedAt(ctx, tx, people)
	if err != nil {
		return nil, err
	}
	out := make(map[string]matching.Past, len(now))
	for id, n := range now {
		var clients []string // the job's, and those they were placed at
		if client != "" {
			clients = append(clients, client)
		}
		for _, b := range archive[id] {
			clients = append(clients, placedAt[b.PersonID]...)
		}
		out[id] = pastOf(n, clients, archive[id], cvs[id], timeOf(noted, id), timeOf(emailed, id), timeOf(moved, id))
	}
	return out, nil
}

// pastOf puts together what is known of one candidate. clients are the
// companies they are off limits at while they work there.
func pastOf(n candidates.Now, clients []string, archive []jobadder.BroughtAs, cvs []documents.CVAdded, noted, emailed, moved *time.Time) matching.Past {
	p := matching.Past{Availability: n.Availability, Company: n.Employer, Since: n.RoleSince, LastContact: laterOf(noted, emailed)}
	switch {
	case p.Company == "":
		p.Company = n.RoleCompany
	case n.RoleCompany != "" && !contacts.SameCompany(p.Company, n.RoleCompany):
		p.Since = "" // their history is not up to date with their profile: since when is not known
	}
	for _, c := range clients {
		p.OffLimits = p.OffLimits || contacts.SameCompany(p.Company, c) || (n.RoleCompany != "" && contacts.SameCompany(n.RoleCompany, c))
	}
	p.Touched = laterOf(p.LastContact, moved)
	came := broughtAt(archive)
	if came == nil || n.AddedAt.Before(came.Add(-atOnce)) { // else the JobAdder import made them: nobody met them that day
		p.Touched = laterOf(p.Touched, &n.AddedAt)
	}
	for _, cv := range cvs {
		if came != nil && cv.Imported && !cv.At.Before(came.Add(-atOnce)) {
			continue // brought by that import too, with no date there
		}
		p.CVFrom = laterOf(p.CVFrom, &cv.At)
	}
	p.Touched = laterOf(p.Touched, p.CVFrom)
	return p
}

// atOnce is how close together what one import brings is dated.
const atOnce = time.Minute

// broughtAt is when someone was first brought in from the archive (nil: never).
func broughtAt(archive []jobadder.BroughtAs) *time.Time {
	var first *time.Time
	for _, b := range archive {
		if first == nil || b.At.Before(*first) {
			first = &b.At
		}
	}
	return first
}

func timeOf(times map[string]time.Time, id string) *time.Time {
	if t, ok := times[id]; ok {
		return &t
	}
	return nil
}

func laterOf(a, b *time.Time) *time.Time {
	if a == nil || (b != nil && b.After(*a)) {
		return b
	}
	return a
}
