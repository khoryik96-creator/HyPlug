package jobadder

// What is around a page of the Waiting list (1.254.0): the archive records
// its records name (a placement's job, a job's company and contact, a
// contact's company, a placement's candidate), for the names JobAdder left
// out of them, and to say which of them Make live would leave in the
// archive, and why.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// around are the archive records of a page and those they name, by entity
// and JobAdder id.
type around struct {
	companies, contacts, jobs map[string]store.JobadderRecordsNamedRow
	people                    map[string]store.JobadderPeopleNamedRow
}

// lookAround gives a page's records the names they leave out, and why any
// would stay in the archive.
func (s *Service) lookAround(ctx context.Context, tx pgx.Tx, q *store.Queries, items []Waiting) error {
	a, err := readAround(ctx, q, items)
	if err != nil {
		return err
	}
	if err := s.markStays(ctx, tx, a, items); err != nil {
		return err
	}
	for i := range items {
		a.name(&items[i])
	}
	return nil
}

// idSet is a set of JobAdder ids to read ("" left out).
type idSet map[string]bool

func (s idSet) add(id string) {
	if id != "" {
		s[id] = true
	}
}

func readAround(ctx context.Context, q *store.Queries, items []Waiting) (*around, error) {
	companies, contacts, jobs, people := idSet{}, idSet{}, idSet{}, []string{}
	for _, w := range items {
		switch w.Entity {
		case "companies":
			companies.add(w.JobadderID)
		case "contacts":
			contacts.add(w.JobadderID)
		case "jobs":
			jobs.add(w.JobadderID)
		}
		companies.add(w.companyRef.ID)
		contacts.add(w.contactRef.ID)
		jobs.add(w.jobRef.ID)
		people = append(people, w.personRef.ID)
	}
	read := func(entity string, ids idSet) (map[string]store.JobadderRecordsNamedRow, error) {
		out := make(map[string]store.JobadderRecordsNamedRow, len(ids))
		if len(ids) == 0 {
			return out, nil
		}
		list := make([]string, 0, len(ids))
		for id := range ids {
			list = append(list, id)
		}
		rows, err := q.JobadderRecordsNamed(ctx, store.JobadderRecordsNamedParams{Entity: entity, JobadderIds: list})
		for _, r := range rows {
			out[r.JobadderID] = r
		}
		return out, err
	}
	a := &around{people: map[string]store.JobadderPeopleNamedRow{}}
	var err error
	if a.jobs, err = read("jobs", jobs); err != nil {
		return nil, err
	}
	for _, r := range a.jobs {
		j := ReadJob([]byte(r.Record))
		companies.add(j.Company.ID)
		contacts.add(j.Contact.ID)
	}
	if a.contacts, err = read("contacts", contacts); err != nil {
		return nil, err
	}
	for _, r := range a.contacts {
		companies.add(ReadContact([]byte(r.Record)).Company.ID)
	}
	if a.companies, err = read("companies", companies); err != nil {
		return nil, err
	}
	rows, err := q.JobadderPeopleNamed(ctx, people)
	for _, r := range rows {
		a.people[r.JobadderID] = r
	}
	return a, err
}

// name fills in what a record left out: a placement's job title, and
// company through its job; a contact's, job's or placement's company; a
// placement's candidate (never one deleted for good in HyPlug, whatever
// the placement's own record still says).
func (a *around) name(w *Waiting) {
	if r, ok := a.jobs[w.jobRef.ID]; ok {
		j := ReadJob([]byte(r.Record))
		if w.Job == nil {
			w.Job = j.Title
		}
		if w.Company == nil && w.companyRef.ID == "" {
			w.Company, w.companyRef = j.Company.Name, j.Company
		}
	}
	if r, ok := a.companies[w.companyRef.ID]; ok && w.Company == nil {
		w.Company = ReadCompany([]byte(r.Record)).Name
	}
	if w.Entity != "placements" {
		return
	}
	if p, ok := a.people[w.personRef.ID]; ok && p.Erased {
		w.Name, w.Forgotten = "", true
	} else if ok && w.Name == "" {
		w.Name = Person{FirstName: p.FirstName, LastName: p.LastName}.FullName(p.JobadderID)
	}
	switch {
	case w.Name != "":
	case w.personRef.ID != "":
		w.Name = "JobAdder " + w.personRef.ID
	default:
		w.Name = "Placement " + w.JobadderID
	}
}
