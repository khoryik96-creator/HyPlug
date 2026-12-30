package jobadder

// What is around a page of the Waiting list (1.254.0): the archive records
// its records name (a placement's job, a job's company and contact, a
// contact's company, a placement's candidate), for the names JobAdder left
// out of them, and to say which of them Make live would leave in the
// archive, and why.

import (
	"context"
	"maps"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// around are the archive records of a page and those they name, by entity
// and JobAdder id.
type around struct {
	companies, contacts, jobs map[string]store.JobadderRecordsNamedRow
	people                    map[string]store.JobadderPeopleNamedRow
	inHyPlug                  map[string]Named // the companies in HyPlug they are put on (live, or chosen), by HyPlug id (none: gone, or in the Bin)
	liveJobs                  map[string]bool  // the jobs made live that are in HyPlug still, by HyPlug id
}

// lookAround gives a page's records the names they leave out, why any would
// stay in the archive, and who left out those that are.
func (s *Service) lookAround(ctx context.Context, tx pgx.Tx, q *store.Queries, items []Waiting) error {
	a, err := s.lookAhead(ctx, tx, q, items)
	if err != nil {
		return err
	}
	for i := range items {
		a.name(&items[i])
	}
	if err := s.companiesAround(ctx, tx, q, items); err != nil {
		return err
	}
	if err := recordFilesAround(ctx, q, items); err != nil {
		return err
	}
	return s.nameWho(ctx, tx, items)
}

// lookAhead reads what is around some records, and says of each why it
// would stay in the archive.
func (s *Service) lookAhead(ctx context.Context, tx pgx.Tx, q *store.Queries, items []Waiting) (*around, error) {
	a, err := readAround(ctx, q, items)
	if err != nil {
		return nil, err
	}
	companies, err := s.deps.Clients.CompaniesNamed(ctx, tx, append(a.hyplugIDs(), targetsOf(a.companies)...))
	if err != nil {
		return nil, err
	}
	for _, c := range companies {
		a.inHyPlug[c.ID] = c
	}
	if a.liveJobs, err = s.deps.Jobs.JobsThere(ctx, tx, targetsOf(a.jobs)); err != nil {
		return nil, err
	}
	return a, s.markStays(ctx, tx, q, a, items)
}

// nameWho names who left the records out of Make live.
func (s *Service) nameWho(ctx context.Context, tx pgx.Tx, items []Waiting) error {
	who := idSet{}
	for _, w := range items {
		who.add(ptr(w.SetBy))
	}
	if len(who) == 0 {
		return nil
	}
	names, err := s.deps.Users.UserNames(ctx, tx, slices.Collect(maps.Keys(who)))
	for i, w := range items {
		items[i].SetByName = opt(names[ptr(w.SetBy)])
	}
	return err
}

// targetsOf are the HyPlug records some archive records are.
func targetsOf(rows map[string]store.JobadderRecordsNamedRow) []string {
	var ids []string
	for _, r := range rows {
		if r.TargetID != nil {
			ids = append(ids, *r.TargetID)
		}
	}
	return ids
}

// hyplugIDs are the companies and contacts in HyPlug someone put the
// records on.
func (a *around) hyplugIDs() []string {
	ids := idSet{}
	see := func(r Ref) {
		if r.InHyPlug() {
			ids.add(r.ID)
		}
	}
	for _, r := range a.contacts {
		see(ReadContact([]byte(r.Record)).Company)
	}
	for _, r := range a.jobs {
		j := ReadJob([]byte(r.Record))
		see(j.Company)
		see(j.Contact)
	}
	return slices.Collect(maps.Keys(ids))
}

// companyName is a company's name as Make live has it: as its own record
// gives it (edited), or as it is in HyPlug (nil: neither is known).
func (a *around) companyName(ref Ref) *string {
	if c, ok := a.inHyPlug[ref.ID]; ok {
		return &c.Name
	}
	return ReadCompany([]byte(a.companies[ref.ID].Record)).Name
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
	a := &around{people: map[string]store.JobadderPeopleNamedRow{}, inHyPlug: map[string]Named{}}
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
// company through its job; a contact's or job's company, as the company's
// own record names it (Make live puts them on that one), and a placement's
// when its own record names none; a placement's candidate (never one
// deleted for good in HyPlug, whatever the placement's own record still
// says).
func (a *around) name(w *Waiting) {
	itsOwn := w.Entity == "placements" && w.Company != nil // what Make live writes of it
	if r, ok := a.jobs[w.jobRef.ID]; ok {
		j := ReadJob([]byte(r.Record))
		if w.Job == nil {
			w.Job = j.Title
		}
		if w.Company == nil && w.companyRef.ID == "" {
			w.Company, w.companyRef = j.Company.Name, j.Company
		}
	}
	if name := a.companyName(w.companyRef); name != nil && !itsOwn {
		w.Company = name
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
