package jobadder

// The Waiting list (1.254.0): what Settings › JobAdder import shows of a
// company, contact, job or placement waiting in the archive, read from its
// record as JobAdder wrote it (never cleaned), so the recruiter can look
// before making it live. Pure: no database. A placement's salary and fee
// are never read here (they are kept apart, and not shown).

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// Waiting is one record of the Waiting list (nil: not in the record).
type Waiting struct {
	ID, JobadderID, Entity, Name                                      string
	Company, Position, Email, Phone, Website, Industry, Location, Job *string
	Status                                                            *string
	Date                                                              *time.Time // a company's or job's date made, a placement's start
	LastActive                                                        *time.Time // a contact's (as sorted, else their record's last change)
	Jobs, Placements, Score                                           *int       // a sorted contact's
	Bucket                                                            *string
	Reasons                                                           []string
	KeptBack                                                          bool   // a contact an earlier triage left in the archive
	Stays                                                             string // why Make live would leave it in the archive ("": it goes live)
	Forgotten                                                         bool   // a placement of a candidate deleted for good in HyPlug
	Edited                                                            bool   // someone changed what Make live writes of it
	SetBy, SetByName                                                  *string
	SetAt                                                             *time.Time // left out of Make live, by whom and when (nil: waiting)
	InHyPlug                                                          *InPlace   // the company or contact there already that Make live uses as it is
	LinkedinURL, Category                                             *string    // a company's page, and its category in HyPlug (a key)
	Files                                                             []WaitingFile
	company                                                           Company

	// The records it names, to read their names from when it does not give
	// them, and whether it can go live without them.
	companyRef, contactRef, jobRef, personRef Ref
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
		w.company, w.LinkedinURL = c, c.LinkedinURL
		w.Industry, w.Location = c.Industry, place(object(o["primaryAddress"]))
		if w.Location == nil {
			w.Location = place(object(o["address"]))
		}
		if chosen := object(o[hyplugMember]); chosen["city"] != nil || chosen["country"] != nil {
			w.Location = opt(strings.Join(slices.DeleteFunc([]string{ptr(c.City), country.Name(ptr(c.Country))},
				func(s string) bool { return s == "" }), ", "))
		}
		w.Status = named(o, "status")
	case "contacts":
		c := ReadContact(record)
		w.Name = orID(nil, jobadderID)
		if name := strings.Join(strings.Fields(c.FirstName+" "+c.LastName), " "); name != "" {
			w.Name = name
		}
		w.Company, w.companyRef, w.Position, w.Email = c.Company.Name, c.Company, c.Title, c.Email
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
		w.Name, w.Company, w.companyRef = orID(j.Title, jobadderID), j.Company.Name, j.Company
		w.contactRef = j.Contact
		w.Status, w.Location, w.Date = j.SourceStatus, j.Location, j.CreatedAt
	case "placements":
		p := ReadPlacement(record) // its Money is never used here
		w.Name, w.personRef = ptr(p.PersonName), p.Person
		w.Job, w.jobRef, w.Company, w.companyRef = p.JobTitle, p.Job, p.CompanyName, p.Company
		w.Status, w.Date = p.SourceStatus, p.StartDate
	}
	if word, ok := statusWords[ptr(text(object(o[hyplugMember]), "status"))]; ok {
		w.Status = &word
	}
	return w
}

// statusWords are HyPlug's words for a job's or placement's status, as its
// own screens say them (web/src/labels.ts JOB_STATUS and PLACEMENT_STATUS):
// what someone chose, else JobAdder's own is shown.
var statusWords = map[string]string{"open": "Open", "on_hold": "On hold", "filled": "Filled", "closed": "Closed",
	"active": "Placed", "cancelled": "Did not start"}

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
// as extracted, without pay or fees. The fields that hold them are taken
// out again (a record kept before a word was known still has them), and an
// amount of money written in any other value (a summary, a custom field of
// a name nobody expected) is taken out of its text. Of a placement whose
// candidate was deleted for good in HyPlug, only what is not about them.
func WaitingFields(record []byte, forgotten bool) ([]Field, error) {
	kept, _, err := SplitPay(record)
	if err != nil {
		return nil, err
	}
	fields, err := Fields(kept)
	if err != nil {
		return nil, err
	}
	if forgotten {
		fields = slices.DeleteFunc(fields, func(f Field) bool { return !aboutNoOne(f.Path) })
	}
	for i := range fields {
		fields[i].Value = redact.WithoutMoney(fields[i].Value)
	}
	return fields, nil
}

// placementFacts are the members of a placement that say nothing about its
// candidate; everything else (their name, email and phones, the summary,
// notes and custom fields people typed) goes with them.
var placementFacts = wordSet("placementId", "approved", "type", "workType", "placementType", "status", "startDate", "endDate", "createdAt", "updatedAt",
	"candidate/candidateId", "job/jobId", "job/jobTitle", "job/title", "job/company", "company")

// aboutNoOne reports a placement's field that is one of placementFacts, or within one.
func aboutNoOne(path []string) bool {
	return len(path) > 0 && (placementFacts[path[0]] || len(path) > 1 && placementFacts[path[0]+"/"+path[1]])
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
