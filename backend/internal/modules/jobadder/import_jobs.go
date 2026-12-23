package jobadder

// Part 2's jobs and placements. A job is made on its company (and contact),
// its JobAdder status kept as written beside HyPlug's reading of it; a
// newer extraction changes it only if no one has since. A placement is made
// on its job, about its archive person (the live candidate once brought
// in), with its salary and fee in HyPlug's placement tables, behind the fee
// and salary permissions. Nothing is queued, sent or reminded for either.
// Neither is put on a company, contact or job in HyPlug's Bin: it stays in
// the archive until that is restored. One whose company or job is left out
// of Make live waits with it (held); a job goes live without a contact left
// out, and is given them once a release makes them live.

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

var (
	jobsQuery       = recordsQuery("jobs", routeJob, routeJobs, routeCompanyJobs, routeContactJobs)
	placementsQuery = recordsQuery("placements", routePlacement, routePlacements, routeJobPlacements, routePersonPlacements, routeCompanyPlaces)
)

func (im *importer) jobs(ctx context.Context) error {
	return im.eachRecord(ctx, "jobs", jobsQuery, im.writeJobs)
}

// writeJobs writes a batch of jobs (an import's, or a release's).
func (im *importer) writeJobs(ctx context.Context, tx pgx.Tx, batch []rec) error {
	q := store.New(tx)
	read := make([]Job, len(batch))
	var contactIDs, chosen []string // chosen: contacts in HyPlug someone put a waiting job on
	for i, r := range batch {
		read[i] = ReadJob(r.read)
		read[i].CreatedAt = im.local(read[i].CreatedAt) // its intake day and year are the agency's
		if !r.again {
			im.counts.year(read[i].CreatedAt).Jobs++
		}
		if read[i].Contact.InHyPlug() {
			chosen = append(chosen, read[i].Contact.ID)
		} else if read[i].Contact.ID != "" {
			contactIDs = append(contactIDs, read[i].Contact.ID)
		}
	}
	contacts, contactInBin, err := im.targets(ctx, tx, q, "contacts", contactIDs)
	if err != nil {
		return err
	}
	binned, err := im.s.deps.Bin.InBin(ctx, tx, chosen)
	if err != nil {
		return err
	}
	for _, id := range chosen { // one gone since: the job is made without them
		if contacts[id] = id; binned[id] {
			delete(contacts, id)
			contactInBin[id] = true
		}
	}
	known := map[string]atCompany{}
	var added, updated []string
	c := &im.counts.Jobs
	for i, r := range batch {
		if r.unchanged() {
			c.Unchanged++
			continue
		}
		j := read[i]
		id, version := "", 0
		if r.old != nil && r.old.TargetID != nil {
			id = *r.old.TargetID
			if r.old.TargetVersion != nil {
				version = int(*r.old.TargetVersion)
			}
		}
		if im.releasing && !r.again {
			if im.releasedJobs == nil {
				im.releasedJobs = map[string]bool{}
			}
			im.releasedJobs[r.jobadderID] = true
		}
		if im.hold || id == "" && r.waitsStill(im) { // nothing live made or changed: one live already keeps its archive row too, for a run after the release
			r.countWaiting(&c.Held, &c.LeftOut)
			if id == "" {
				if _, err := im.keep(ctx, q, "jobs", r, outcome{leftOut: Held}); err != nil {
					return err
				}
			}
			continue
		}
		at, err := im.companyOf(ctx, tx, q, j.Company, known)
		if err != nil {
			return err
		}
		if at.waits { // its company is left out: it waits with it (made by an earlier run: left as it is)
			im.countWaitingWith(at.aside, &c.Held, &c.LeftOutWith)
			if id == "" {
				if _, err := im.keep(ctx, q, "jobs", r, outcome{leftOut: Held}); err != nil {
					return err
				}
			}
			continue
		}
		inBin := at.inBin || contactInBin[j.Contact.ID]
		if inBin && id != "" { // made by an earlier run: left as it is, its newer extraction for a run after the restore
			c.InBin++
			continue
		}
		out := outcome{}
		newID, newVersion, changed := id, version, false
		if at.id != "" && !inBin {
			title := "JobAdder job " + r.jobadderID // a job must have a title
			if j.Title != nil {
				title = cut(*j.Title, 200)
			}
			in := JobIn{CompanyID: at.id, ContactID: opt(contacts[j.Contact.ID]), Title: title, Status: j.Status,
				SourceStatus: j.SourceStatus, Location: j.Location, Description: j.Description, CreatedAt: j.CreatedAt}
			if newID, newVersion, changed, err = im.importJob(ctx, tx, id, version, in); err != nil {
				return fmt.Errorf("job %s: %w", r.jobadderID, err)
			}
		}
		switch {
		case inBin:
			out.leftOut = InBin
			c.InBin++
		case newID == "":
			out.leftOut = NoCompany
			c.NoCompany++
		case id == "":
			added = append(added, newID)
			c.Added++
		case changed && r.again:
			updated = append(updated, newID)
			c.Relinked++
		case changed:
			updated = append(updated, newID)
			c.Updated++
		default:
			c.Kept++ // changed in HyPlug since (or its company gone): left as it is
		}
		if newID != "" {
			v := int32(newVersion) //nolint:gosec // versions are small
			out.target, out.version = &newID, &v
		}
		if _, err := im.keep(ctx, q, "jobs", r, out); err != nil {
			return err
		}
	}
	return im.audited(ctx, tx, "jobadder.jobs_imported", map[string][]string{"added": added, "updated": updated})
}

// local is a moment in the agency's time zone (unchanged when none is set).
func (im *importer) local(t *time.Time) *time.Time {
	if t == nil || im.s.deps.Zone == nil {
		return t
	}
	l := t.In(im.s.deps.Zone)
	return &l
}

// importJob makes or updates the job; one whose company or contact has
// gone from HyPlug since is made without the contact, else left out ("").
func (im *importer) importJob(ctx context.Context, tx pgx.Tx, id string, version int, in JobIn) (string, int, bool, error) {
	for {
		var newID string
		var v int
		var changed bool
		err := pgx.BeginFunc(ctx, tx, func(sp pgx.Tx) error {
			var err error
			newID, v, changed, err = im.s.deps.Jobs.ImportJob(ctx, sp, id, version, in)
			return err
		})
		switch {
		case isGone(err) && in.ContactID != nil:
			in.ContactID = nil
		case isGone(err):
			return id, version, false, nil
		default:
			return newID, v, changed, err
		}
	}
}

func (im *importer) placements(ctx context.Context) error {
	return im.eachRecord(ctx, "placements", placementsQuery, im.writePlacements)
}

// writePlacements writes a batch of placements (an import's, or a release's).
func (im *importer) writePlacements(ctx context.Context, tx pgx.Tx, batch []rec) error {
	q := store.New(tx)
	read := make([]Placement, len(batch))
	var jobIDs, personIDs []string
	for i, r := range batch {
		p := ReadPlacement(r.read)
		read[i] = p
		y := im.counts.year(p.StartDate)
		y.Placements++
		if p.Money.Unread {
			im.counts.Placements.FeesUnread++
		}
		if !p.Cancelled && p.Money.FeeAmount != nil {
			add(y.Fees, *p.Money.FeeCurrency, *p.Money.FeeAmount)
		}
		jobIDs, personIDs = append(jobIDs, p.Job.ID), append(personIDs, p.Person.ID)
	}
	jobs, jobInBin, err := im.targets(ctx, tx, q, "jobs", jobIDs)
	if err != nil {
		return err
	}
	still, err := q.JobadderStillWaiting(ctx, store.JobadderStillWaitingParams{Entity: "jobs", JobadderIds: jobIDs})
	if err != nil {
		return err
	}
	waiting := make(map[string]bool, len(still)) // whether its job is left out itself, by JobAdder id
	for _, j := range still {
		waiting[j.JobadderID] = j.SetAside
	}
	rows, err := q.JobadderPeopleIDs(ctx, personIDs)
	if err != nil {
		return err
	}
	people := make(map[string]store.JobadderPeopleIDsRow, len(rows))
	for _, row := range rows {
		people[row.JobadderID] = row
	}
	var added, updated []string
	c := &im.counts.Placements
	for i, r := range batch {
		if r.unchanged() {
			c.Unchanged++
			continue
		}
		p := read[i]
		var old *string
		if r.old != nil {
			old = r.old.TargetID
		}
		if im.hold || old == nil && r.waitsStill(im) { // nothing live made or changed: one live already keeps its archive row too, for a run after the release
			r.countWaiting(&c.Held, &c.LeftOut)
			if old == nil {
				if _, err := im.keep(ctx, q, "placements", r, outcome{leftOut: Held}); err != nil {
					return err
				}
			}
			continue
		}
		out := outcome{}
		jobID := jobs[p.Job.ID]
		aside, jobWaits := waiting[p.Job.ID]
		switch {
		case jobID == "" && old != nil: // its job left as it was: so is it
			out.target = old
			c.Unchanged++
		case jobWaits: // its job is left out, or waits: it waits with it
			out.leftOut = Held
			im.countWaitingWith(aside, &c.Held, &c.LeftOutWith)
		case jobInBin[p.Job.ID]:
			out.leftOut = InBin
			c.InBin++
		case jobID == "":
			out.leftOut = NoJob
			c.NoJob++
		case p.StartDate == nil:
			out.leftOut = NoStartDate
			c.NoStartDate++
		default:
			id, err := im.importPlacement(ctx, tx, ptr(old), im.placementIn(p, jobID, people, r.jobadderID))
			if err != nil {
				return fmt.Errorf("placement %s: %w", r.jobadderID, err)
			}
			switch {
			case id == "":
				out.leftOut = NoJob
				c.NoJob++
			case old == nil:
				out.target = &id
				added = append(added, id)
				c.Added++
			default:
				out.target = &id
				updated = append(updated, id)
				c.Updated++
			}
		}
		if _, err := im.keep(ctx, q, "placements", r, out); err != nil {
			return err
		}
	}
	return im.audited(ctx, tx, "jobadder.placements_imported", map[string][]string{"added": added, "updated": updated})
}

// placementIn is a placement as the placements module takes it.
func (im *importer) placementIn(p Placement, jobID string, people map[string]store.JobadderPeopleIDsRow, jobadderID string) PlacementIn {
	in := PlacementIn{JobID: jobID, SourceStatus: p.SourceStatus, Status: "active", StartDate: *p.StartDate, EndDate: p.EndDate,
		GuaranteeDays: p.GuaranteeDays, JobTitle: p.JobTitle, CompanyName: p.CompanyName, JobType: "permanent", CreatedAt: p.CreatedAt,
		Money: p.Money}
	if in.EndDate != nil && in.EndDate.Before(in.StartDate) {
		in.EndDate = nil // an end before the start HyPlug cannot hold: it stays in the archive
	}
	if p.Cancelled {
		in.Status = "cancelled"
	}
	if p.Contract {
		in.JobType = "contract"
	}
	name := p.PersonName
	if person, ok := people[p.Person.ID]; ok {
		in.PersonID = &person.ID
		if name == nil {
			full := Person{FirstName: person.FirstName, LastName: person.LastName}.FullName(person.JobadderID)
			name = &full
		}
	}
	if name == nil {
		who := "JobAdder placement " + jobadderID
		if p.Person.ID != "" {
			who = "JobAdder " + p.Person.ID
		}
		name = &who
	}
	n := cut(*name, 300)
	in.CandidateName = &n
	if in.JobTitle != nil {
		t := cut(*in.JobTitle, 200)
		in.JobTitle = &t
	}
	if in.CompanyName != nil {
		cn := cut(*in.CompanyName, 200)
		in.CompanyName = &cn
	}
	if in.SourceStatus != nil {
		s := cut(*in.SourceStatus, 200)
		in.SourceStatus = &s
	}
	return in
}

// importPlacement writes the placement ("" when its job has gone from
// HyPlug since).
func (im *importer) importPlacement(ctx context.Context, tx pgx.Tx, id string, in PlacementIn) (string, error) {
	var out string
	err := pgx.BeginFunc(ctx, tx, func(sp pgx.Tx) error {
		var err error
		out, err = im.s.deps.Placements.ImportPlacement(ctx, sp, id, in)
		return err
	})
	if isGone(err) {
		return "", nil
	}
	return out, err
}
