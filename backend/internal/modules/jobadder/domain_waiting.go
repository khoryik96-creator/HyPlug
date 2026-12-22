package jobadder

// The Waiting list (1.253.0): what Settings › JobAdder import shows of a
// company, contact, job or placement waiting in the archive, read from its
// record as JobAdder wrote it (never cleaned), so the recruiter can look
// before making it live. Pure: no database. A placement's salary and fee
// are never read here (they are kept apart, and not shown).

import (
	"encoding/json"
	"strings"
	"time"
)

// Waiting is one record of the Waiting list (nil: not in the record).
type Waiting struct {
	ID, JobadderID, Entity, Name                                       string
	Company, Position, Email, Phone, Website, Industry, Location, Job *string
	Status                                                             *string
	Date                                                               *time.Time // a company's or job's date made, a placement's start
	LastActive                                                         *time.Time // a contact's (as sorted, else their record's last change)
	Jobs, Placements, Score                                            *int       // a sorted contact's
	Bucket                                                             *string
	Reasons                                                            []string
	KeptBack                                                           bool // a contact an earlier triage left in the archive

	// JobAdder ids of the records it names, to read their names from when it does not give them.
	companyRef, jobRef, personRef string
}

// ReadWaiting reads a waiting record of an entity (companies, contacts,
// jobs, placements).
func ReadWaiting(entity, jobadderID string, record []byte) Waiting {
	w := Waiting{JobadderID: jobadderID, Entity: entity}
	o := object(record)
	switch entity {
	case "companies":
		c := ReadCompany(record)
		w.Name, w.Website, w.Phone, w.Date = orID(c.Name, jobadderID), c.Website, c.Phone, c.CreatedAt
		w.Industry = firstNamed(o, "industry", "industries", "category", "sector")
		w.Location = place(object(o["primaryAddress"]))
		if w.Location == nil {
			w.Location = place(object(o["address"]))
		}
		w.Status = named(o, "status")
	case "contacts":
		c := ReadContact(record)
		w.Name = orID(nil, jobadderID)
		if name := strings.Join(strings.Fields(c.FirstName+" "+c.LastName), " "); name != "" {
			w.Name = name
		}
		w.Company, w.companyRef, w.Position, w.Email = c.Company.Name, c.Company.ID, c.Title, c.Email
		w.Phone = c.Mobile
		if w.Phone == nil {
			w.Phone = c.Phone
		}
		w.LastActive = c.UpdatedAt
		if w.LastActive == nil {
			w.LastActive = c.CreatedAt
		}
		w.Status = named(o, "status")
	case "jobs":
		j := ReadJob(record)
		w.Name, w.Company, w.companyRef = orID(j.Title, jobadderID), j.Company.Name, j.Company.ID
		w.Status, w.Location, w.Date = j.SourceStatus, j.Location, j.CreatedAt
	case "placements":
		p := ReadPlacement(record) // its Money is never used here
		w.Name, w.personRef = ptr(p.PersonName), p.Person.ID
		w.Job, w.jobRef, w.Company, w.companyRef = p.JobTitle, p.Job.ID, p.CompanyName, p.Company.ID
		w.Status, w.Date = p.SourceStatus, p.StartDate
	}
	return w
}

// orID is a name, else "JobAdder <id>" (as an archive person's).
func orID(name *string, jobadderID string) string {
	if name != nil && strings.TrimSpace(*name) != "" {
		return strings.TrimSpace(*name)
	}
	return "JobAdder " + jobadderID
}

// firstNamed is the first of keys that is a string or a named object, or a
// list of them (their names joined).
func firstNamed(o map[string]json.RawMessage, keys ...string) *string {
	for _, k := range keys {
		if s := named(o, k); s != nil {
			return s
		}
		list, _ := items(o[k])
		var names []string
		for _, it := range list {
			if s := named(map[string]json.RawMessage{"v": it}, "v"); s != nil {
				names = append(names, strings.TrimSpace(*s))
			}
		}
		if len(names) > 0 {
			joined := strings.Join(names, ", ")
			return &joined
		}
	}
	return nil
}

// place is an address's town, state and country, as written.
func place(addr map[string]json.RawMessage) *string {
	var parts []string
	for _, k := range []string{"city", "state", "country"} {
		if s := named(addr, k); s != nil {
			parts = append(parts, strings.TrimSpace(*s))
		}
	}
	if len(parts) == 0 {
		return nil
	}
	s := strings.Join(parts, ", ")
	return &s
}

// WaitingFields are a waiting record's fields for its details: every value
// as extracted, with any pay or fee field taken out again (the record is
// kept without them; this keeps it so).
func WaitingFields(record []byte) ([]Field, error) {
	kept, _, err := SplitPay(record)
	if err != nil {
		return nil, err
	}
	return Fields(kept)
}

// WaitingWords are a Waiting list search's words, each ready for LIKE (its
// % and _ taken as written).
func WaitingWords(q string) []string {
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	words := []string{}
	for _, w := range strings.Fields(q) {
		words = append(words, escape.Replace(w))
	}
	return words
}
