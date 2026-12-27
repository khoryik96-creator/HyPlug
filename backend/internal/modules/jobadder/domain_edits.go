package jobadder

// What someone changed of a waiting record (00348), as pure
// functions: which fields Make live writes for each kind, what a record
// gives for each, and ApplyEdits, the one place that puts the changes into
// a record. The import and the release read a record's rec.read (ApplyEdits
// of the whole record), everything else jobadder_record.edited_record
// (ApplyEdits of the record as kept, without pay). JobAdder's own record is
// never changed.

import (
	"encoding/json"
	"regexp"
	"strconv"
	"time"
)

// Edit is a field's new value (nil: emptied). A company's or contact's is
// their name, with ID: their JobAdder id, or their HyPlug id (InHyPlug).
type Edit struct {
	Value *string `json:"value"`
	ID    string  `json:"id,omitempty"`
}

// Edits are a record's changed fields, by name (EditFields).
type Edits map[string]Edit

// EditField is a field Make live writes, in the form's order.
type EditField struct {
	Name     string
	Required bool // cannot be emptied
}

var editFields = map[string][]EditField{
	"companies": {{"name", true}, {"category", false}, {"website", false}, {"phone", false}, {"linkedinUrl", false}, {"industry", false}, {"size", false},
		{"address", false}, {"city", false}, {"country", false}, {"about", false}},
	"contacts": {{"firstName", true}, {"lastName", false}, {"position", false}, {"company", true}, {"email", false}, {"mobile", false},
		{"phone", false}},
	"jobs": {{"title", true}, {"company", true}, {"contact", false}, {"location", false}, {"status", true}, {"description", false}},
	"placements": {{"startDate", true}, {"endDate", false}, {"jobTitle", false}, {"companyName", false}, {"status", true}, {"type", true},
		{"guaranteeDays", false}},
}

// EditFields are the fields that can be edited of an entity's records.
func EditFields(entity string) []EditField { return editFields[entity] }

// ReadEdits reads a record's edits as kept (nil: none).
func ReadEdits(kept *string) (Edits, error) {
	e := Edits{}
	if kept == nil {
		return e, nil
	}
	return e, json.Unmarshal([]byte(*kept), &e)
}

// Kept is the edits as jobadder_record keeps them (nil: none).
func (e Edits) Kept() *string {
	if len(e) == 0 {
		return nil
	}
	s := string(raw(e))
	return &s
}

// scoredFields are the contact's fields their score reads.
var scoredFields = []string{"firstName", "lastName", "email", "company"}

// ScoredAs is the checksum of what a contact's score is of, when an edit
// changed it (nil: their record's own, sha).
func (e Edits) ScoredAs(entity, sha string) *string {
	if entity != "contacts" {
		return nil
	}
	of := Edits{}
	for _, f := range scoredFields {
		if v, ok := e[f]; ok {
			of[f] = v
		}
	}
	kept := of.Kept()
	if kept == nil {
		return nil
	}
	sum := sha256Hex([]byte(sha + *kept))
	return &sum
}

// hyplugMember holds what an edit says that JobAdder's own fields would lose
// or misstate: HyPlug's status of a job or placement (JobAdder's is kept
// beside it, as JobAdder wrote it), and what a company has in HyPlug only
// (companyChoices; null: emptied).
const hyplugMember = "hyplug"

var hyplugRef = regexp.MustCompile(`^(comp|cont)_[0-9a-hjkmnp-tv-z]{26}$`)

// InHyPlug reports a reference to a company or contact in HyPlug (chosen in
// an edit), not to one of JobAdder's.
func (r Ref) InHyPlug() bool { return hyplugRef.MatchString(r.ID) }

// ApplyEdits is the record with its edits put in, so that every reader
// (ReadCompany, ReadContact, ReadJob, ReadPlacement, the keys of 00348)
// reads them: every other place a field is read from goes, so that one
// emptied does not come back from another. Without edits, the record itself.
func ApplyEdits(entity string, record []byte, e Edits) ([]byte, error) {
	if len(e) == 0 {
		return record, nil
	}
	o := object(record)
	if o == nil {
		o = map[string]json.RawMessage{}
	}
	for _, f := range editFields[entity] {
		if v, ok := e[f.Name]; ok {
			applyEdit(o, entity, f.Name, v)
		}
	}
	return json.Marshal(o)
}

func applyEdit(o map[string]json.RawMessage, entity, field string, v Edit) {
	switch entity + "." + field {
	case "companies.website":
		page := companyLinkedin(o)
		put(o, v.Value, "website", "url", "webSite")
		inside(o, "primaryAddress", func(a map[string]json.RawMessage) { put(a, nil, "url", "website") })
		if page != nil && companyLinkedin(o) == nil { // JobAdder had it as the website: the company keeps it
			choose(o, "linkedinUrl", page)
		}
	case "companies.phone":
		put(o, v.Value, "phone")
		inside(o, "primaryAddress", func(a map[string]json.RawMessage) { put(a, nil, "phone") })
	case "companies.category", "companies.linkedinUrl", "companies.industry", "companies.size", "companies.address", "companies.city",
		"companies.country", "companies.about":
		choose(o, field, v.Value)
	case "contacts.position":
		put(o, v.Value, "position", "title")
	case "contacts.company", "jobs.company":
		putRef(o, "company", "companyId", v)
	case "jobs.contact":
		putRef(o, "contact", "contactId", v)
	case "jobs.title":
		put(o, v.Value, "jobTitle", "title")
	case "jobs.description":
		put(o, v.Value, "description", "jobDescription")
	case "jobs.status", "placements.status":
		o[hyplugMember] = raw(map[string]*string{"status": v.Value})
	case "placements.jobTitle":
		job := orEmpty(object(o["job"]))
		put(job, v.Value, "jobTitle", "title")
		o["job"] = raw(job)
	case "placements.companyName":
		putCompanyName(o, v.Value)
	case "placements.guaranteeDays":
		put(o, nil, "guaranteeDays", "guaranteePeriod", "guarantee", "guaranteeEndDate", "guaranteeExpiryDate", "guaranteeDate")
		if n, err := strconv.Atoi(ptr(v.Value)); err == nil {
			o["guaranteeDays"] = raw(n)
		}
	default: // a contact's names, email and phones, a company's name, a job's location, a placement's dates and type
		put(o, v.Value, field)
	}
}

// choose keeps a company's field in the hyplug member (nil: emptied).
func choose(o map[string]json.RawMessage, field string, value *string) {
	chosen := orEmpty(object(o[hyplugMember]))
	chosen[field] = raw(value)
	o[hyplugMember] = raw(chosen)
}

// putCompanyName names a placement's company where ReadPlacement reads it:
// its job's, when that has an id, else its own.
func putCompanyName(o map[string]json.RawMessage, name *string) {
	job, own := object(o["job"]), object(o["company"])
	of := object(job["company"])
	inJob := scalar(of, "companyId") != ""
	if of != nil {
		put(of, nil, "name", "firstName", "lastName")
		if inJob {
			put(of, name, "name")
		}
		job["company"] = raw(of)
		o["job"] = raw(job)
	}
	if own == nil && (inJob || name == nil) {
		return
	}
	own = orEmpty(own)
	put(own, nil, "firstName", "lastName")
	put(own, name, "name")
	o["company"] = raw(own)
}

// put sets the first key to a value (nil: none) and takes the others out.
func put(o map[string]json.RawMessage, value *string, keys ...string) {
	for _, k := range keys {
		delete(o, k)
	}
	if value != nil {
		o[keys[0]] = raw(*value)
	}
}

func putRef(o map[string]json.RawMessage, key, idKey string, v Edit) {
	delete(o, key)
	if v.ID != "" {
		o[key] = raw(map[string]*string{idKey: &v.ID, "name": v.Value})
	}
}

func inside(o map[string]json.RawMessage, key string, f func(map[string]json.RawMessage)) {
	if inner := object(o[key]); inner != nil {
		f(inner)
		o[key] = raw(inner)
	}
}

func orEmpty(o map[string]json.RawMessage) map[string]json.RawMessage {
	if o == nil {
		return map[string]json.RawMessage{}
	}
	return o
}

// raw is a value as JSON (texts, numbers and maps of them: they always can be).
func raw(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

// EditValues are what a record gives for each field that can be edited, as
// an edit of it would be (a status and type as HyPlug's, a date as
// 2016-02-01): of the record as sent and as edited, what the form shows.
func EditValues(entity string, record []byte) Edits {
	ref := func(r Ref) Edit { return Edit{Value: r.Name, ID: r.ID} }
	switch entity {
	case "companies":
		c := ReadCompany(record)
		return Edits{"name": {Value: c.Name}, "website": {Value: c.Website}, "phone": {Value: c.Phone},
			"category":    {Value: c.Category}, // as chosen; what JobAdder's says needs the agency's list (Service.valuesOf)
			"linkedinUrl": {Value: c.LinkedinURL}, "industry": {Value: c.Industry}, "size": {Value: c.Size}, "address": {Value: c.Address},
			"city": {Value: c.City}, "country": {Value: c.Country}, "about": {Value: c.About}}
	case "contacts":
		c := ReadContact(record)
		return Edits{"firstName": {Value: opt(c.FirstName)}, "lastName": {Value: opt(c.LastName)}, "position": {Value: c.Title},
			"company": ref(c.Company), "email": {Value: c.Email}, "mobile": {Value: c.Mobile}, "phone": {Value: c.Phone}}
	case "jobs":
		j := ReadJob(record)
		return Edits{"title": {Value: j.Title}, "company": ref(j.Company), "contact": ref(j.Contact), "location": {Value: j.Location},
			"status": {Value: &j.Status}, "description": {Value: j.Description}}
	case "placements":
		p := ReadPlacement(record)
		status, kind, days := "active", "permanent", strconv.Itoa(p.GuaranteeDays)
		if p.Cancelled {
			status = "cancelled"
		}
		if p.Contract {
			kind = "contract"
		}
		return Edits{"startDate": {Value: dayText(p.StartDate)}, "endDate": {Value: dayText(p.EndDate)}, "jobTitle": {Value: p.JobTitle},
			"companyName": {Value: p.CompanyName}, "status": {Value: &status}, "type": {Value: &kind}, "guaranteeDays": {Value: &days}}
	}
	return nil
}

func dayText(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := t.Format(time.DateOnly)
	return &s
}
