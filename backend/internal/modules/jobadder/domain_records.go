package jobadder

// What is read from JobAdder's companies, contacts, jobs, placements and
// invoices (part 2 of the import) to make or find them in HyPlug: taken
// from the fields as written, never cleaned. A status is read into HyPlug's
// few (a job open, on hold, filled or closed; a placement standing or
// cancelled) and kept as written beside it; an amount is kept only when
// HyPlug can hold it exactly as written, never worked out from others.

import (
	"encoding/json"
	"math/big"
	"regexp"
	"strings"
	"time"
)

// The JobAdder API routes part 2 reads.
const (
	routeCompany          = "/companies/{companyId}"
	routeCompanies        = "/companies"
	routeContact          = "/contacts/{contactId}"
	routeContacts         = "/contacts"
	routeCompanyContacts  = "/companies/{companyId}/contacts"
	routeJob              = "/jobs/{jobId}"
	routeJobs             = "/jobs"
	routeCompanyJobs      = "/companies/{companyId}/jobs"
	routeContactJobs      = "/contacts/{contactId}/jobs"
	routePlacement        = "/placements/{placementId}"
	routePlacements       = "/placements"
	routeJobPlacements    = "/jobs/{jobId}/placements"
	routePersonPlacements = "/candidates/{candidateId}/placements"
	routeCompanyPlaces    = "/companies/{companyId}/placements"
	routeJobInvoices      = "/jobs/{jobId}/invoices"
	routeJobInvoice       = "/jobs/{jobId}/invoices/{invoiceId}"
)

// day is the first of keys that reads as a calendar day, the day as
// written (at midnight UTC): "2022-05-02T00:00:00+08:00" is 2 May, not the
// 1 May it is in UTC. Start, end, guarantee and invoice dates are days.
func day(o map[string]json.RawMessage, keys ...string) *time.Time {
	for _, k := range keys {
		s := text(o, k)
		if s == nil {
			continue
		}
		for _, layout := range timeLayouts {
			if t, err := time.Parse(layout, strings.TrimSpace(*s)); err == nil {
				d := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
				return &d
			}
		}
	}
	return nil
}

// Ref is a short reference inside a record (a contact's company, a job's
// contact): its JobAdder id and the name given.
type Ref struct {
	ID   string
	Name *string
	Raw  json.RawMessage // as written
}

func refOf(o map[string]json.RawMessage, key, idKey string) Ref {
	raw, ok := o[key]
	inner := object(raw)
	if !ok || inner == nil {
		return Ref{}
	}
	r := Ref{ID: scalar(inner, idKey), Name: text(inner, "name"), Raw: raw}
	if r.Name == nil {
		if name := strings.Join(strings.Fields(ptr(text(inner, "firstName"))+" "+ptr(text(inner, "lastName"))), " "); name != "" {
			r.Name = &name
		}
	}
	return r
}

// firstText is the first of keys that is a non-empty string.
func firstText(o map[string]json.RawMessage, keys ...string) *string {
	for _, k := range keys {
		if s := text(o, k); s != nil {
			return s
		}
	}
	return nil
}

// named is a member that is a string, or an object's name ({"name": ...}).
func named(o map[string]json.RawMessage, key string) *string {
	if s := text(o, key); s != nil {
		return s
	}
	return text(object(o[key]), "name")
}

// Company is what is read from a company record.
type Company struct {
	Name           *string
	Website, Phone *string
	CreatedAt      *time.Time
}

// ReadCompany reads a company record (JobAdder's CompanyRepresentation).
func ReadCompany(record []byte) Company {
	o := object(record)
	addr := object(o["primaryAddress"])
	c := Company{Name: text(o, "name"), Website: firstText(o, "website", "url", "webSite"), Phone: text(o, "phone"),
		CreatedAt: moment(o, "createdAt", "dateCreated")}
	if c.Website == nil {
		c.Website = firstText(addr, "url", "website")
	}
	if c.Phone == nil {
		c.Phone = text(addr, "phone")
	}
	return c
}

// Contact is what is read from a contact record.
type Contact struct {
	FirstName, LastName         string
	Title, Email, Phone, Mobile *string
	Company                     Ref
	CreatedAt                   *time.Time
	UpdatedAt                   *time.Time // last changed in JobAdder (1.226.0: how recently they were active)
}

// ReadContact reads a contact record (JobAdder's ContactRepresentation).
func ReadContact(record []byte) Contact {
	o := object(record)
	c := Contact{FirstName: ptr(text(o, "firstName")), LastName: ptr(text(o, "lastName")), Title: firstText(o, "position", "title"),
		Email: text(o, "email"), Phone: text(o, "phone"), Mobile: text(o, "mobile"), Company: refOf(o, "company", "companyId"),
		CreatedAt: moment(o, "createdAt", "dateCreated"), UpdatedAt: moment(o, "updatedAt", "dateUpdated", "lastUpdated")}
	return c
}

// Job is what is read from a job record.
type Job struct {
	Title                 *string
	Company, Contact      Ref
	SourceStatus          *string
	Active                *bool  // the status's "active" flag, if given
	Status                string // HyPlug's: as edited, else read from SourceStatus and Active
	Location, Description *string
	CreatedAt             *time.Time
}

// ReadJob reads a job record (JobAdder's JobOrderRepresentation).
func ReadJob(record []byte) Job {
	o := object(record)
	j := Job{Title: firstText(o, "jobTitle", "title"), Company: refOf(o, "company", "companyId"), Contact: refOf(o, "contact", "contactId"),
		SourceStatus: named(o, "status"), Location: named(o, "location"), Description: firstText(o, "description", "jobDescription"),
		CreatedAt: moment(o, "createdAt", "dateCreated")}
	var active bool
	if raw, ok := object(o["status"])["active"]; ok && json.Unmarshal(raw, &active) == nil {
		j.Active = &active
	}
	if j.Status = ptr(text(object(o[hyplugMember]), "status")); j.Status == "" {
		j.Status = JobStatus(j.SourceStatus, j.Active)
	}
	return j
}

// JobStatus is HyPlug's reading of a JobAdder job status: filled when it
// says so, closed when it says so, on hold when it says so (in any case or
// spacing), open when it says so, else by its "active" flag (closed when
// not given: an old job is not worked on).
func JobStatus(name *string, active *bool) string {
	w := map[string]bool{}
	if name != nil {
		ws := words(*name)
		for i, word := range ws {
			w[word] = true
			if word == "on" && i+1 < len(ws) && ws[i+1] == "hold" {
				w["onhold"] = true
			}
		}
	}
	switch {
	case w["filled"] || w["placed"]:
		return "filled"
	case w["closed"] || w["cancelled"] || w["canceled"] || w["lost"] || w["withdrawn"] || w["expired"] || w["inactive"] || w["dead"]:
		return "closed"
	case w["onhold"]:
		return "on_hold"
	case w["open"] || w["active"] || w["current"] || w["live"]:
		return "open"
	case active != nil && *active:
		return "open"
	}
	return "closed"
}

// Money is a placement's salary and fee as HyPlug can hold them exactly as
// written (each nil when not given, or not so).
type Money struct {
	SalaryAmount, SalaryCurrency, SalaryPeriod *string
	FeeAmount, FeePercent, FeeCurrency         *string
	Unread                                     bool // a salary or fee was given that could not be kept as written
}

var (
	amountText  = regexp.MustCompile(`^[0-9]{1,12}(\.[0-9]{1,2})?$`)
	percentText = regexp.MustCompile(`^[0-9]{1,3}(\.[0-9]{1,2})?$`)
	currency    = regexp.MustCompile(`^[A-Z]{3}$`)
)

// number is a member that is a number (or a string of one) as written;
// given is false when it is missing or null.
func number(o map[string]json.RawMessage, keys ...string) (value string, given bool) {
	for _, k := range keys {
		raw, ok := o[k]
		if !ok || string(raw) == "null" {
			continue
		}
		if s := text(o, k); s != nil {
			return strings.TrimSpace(*s), true
		}
		return strings.TrimSpace(string(raw)), true
	}
	return "", false
}

// periods are the ways JobAdder says what a rate is per.
var periods = map[string]string{"hour": "hour", "hourly": "hour", "day": "day", "daily": "day", "month": "month", "monthly": "month",
	"year": "year", "yearly": "year", "annum": "year", "annual": "year", "annually": "year"}

// ReadMoney reads a placement's salary ({"rate", "ratePer", "currency"})
// and fee ({"fee": {"amount", "percent", "currency"}} or feeAmount and
// feePercent beside it). A fee without its currency is in the salary's (or
// the placement's) currency; a percentage is kept only with its amount and
// a salary, as HyPlug keeps them.
func ReadMoney(record []byte) Money {
	o := object(record)
	var m Money
	salary := object(o["salary"])
	rate, rateGiven := number(salary, "rate", "amount", "value")
	per := strings.ToLower(ptr(firstText(salary, "ratePer", "per", "period")))
	cur := ptr(text(salary, "currency"))
	switch {
	case rateGiven && amountText.MatchString(rate) && periods[per] != "" && currency.MatchString(cur):
		period := periods[per]
		m.SalaryAmount, m.SalaryCurrency, m.SalaryPeriod = &rate, &cur, &period
	case rateGiven:
		m.Unread = true
	}
	fee := object(o["fee"])
	amount, amountGiven := number(fee, "amount", "value", "total")
	if !amountGiven {
		amount, amountGiven = number(o, "feeAmount")
	}
	percent, percentGiven := number(fee, "percent", "percentage")
	if !percentGiven {
		percent, percentGiven = number(o, "feePercent", "feePercentage")
	}
	feeCur := firstText(fee, "currency")
	if feeCur == nil {
		feeCur = firstText(o, "feeCurrency", "currency")
	}
	if feeCur == nil {
		feeCur = m.SalaryCurrency
	}
	switch {
	case amountGiven && amountText.MatchString(amount) && feeCur != nil && currency.MatchString(*feeCur):
		m.FeeAmount, m.FeeCurrency = &amount, feeCur
	case amountGiven || percentGiven:
		m.Unread = true
	}
	if percentGiven && m.FeeAmount != nil {
		if pct, ok := new(big.Rat).SetString(percent); ok && percentText.MatchString(percent) && pct.Sign() > 0 &&
			pct.Cmp(big.NewRat(100, 1)) <= 0 && m.SalaryAmount != nil {
			m.FeePercent = &percent
		} else {
			m.Unread = true
		}
	}
	return m
}

// Placement is what is read from a placement record.
type Placement struct {
	Job, Person, Company    Ref
	JobTitle, SourceStatus  *string
	Cancelled               bool
	StartDate, EndDate      *time.Time
	GuaranteeDays           int
	Contract                bool
	CreatedAt               *time.Time
	Money                   Money
	PersonName, CompanyName *string
}

// ReadPlacement reads a placement record (JobAdder's PlacementRepresentation).
func ReadPlacement(record []byte) Placement {
	o := object(record)
	job := object(o["job"])
	p := Placement{Job: refOf(o, "job", "jobId"), Person: refOf(o, "candidate", "candidateId"), Company: refOf(job, "company", "companyId"),
		JobTitle: firstText(job, "jobTitle", "title"), SourceStatus: named(o, "status"),
		StartDate: day(o, "startDate"), EndDate: day(o, "endDate"), CreatedAt: moment(o, "createdAt", "dateCreated"), Money: ReadMoney(record)}
	if p.Company.ID == "" {
		p.Company = refOf(o, "company", "companyId")
	}
	p.PersonName, p.CompanyName = p.Person.Name, p.Company.Name
	if p.SourceStatus != nil {
		for _, w := range words(*p.SourceStatus) {
			if w == "cancelled" || w == "canceled" || w == "cancel" || w == "withdrawn" {
				p.Cancelled = true
			}
		}
	}
	if s := text(object(o[hyplugMember]), "status"); s != nil {
		p.Cancelled = *s == "cancelled"
	}
	for _, key := range []string{"type", "workType", "placementType"} {
		if kind := named(o, key); kind != nil {
			for _, w := range words(*kind) {
				if w == "contract" || w == "temp" || w == "temporary" || w == "contractor" {
					p.Contract = true
				}
			}
			break
		}
	}
	p.GuaranteeDays = guaranteeDays(o, p.StartDate)
	return p
}

// guaranteeDays is the guarantee as given: its days, or its end day less
// the start day; 0 when not given, at most 365 (HyPlug's longest).
func guaranteeDays(o map[string]json.RawMessage, start *time.Time) int {
	days := -1
	g := object(o["guarantee"])
	for _, src := range []struct {
		o    map[string]json.RawMessage
		keys []string
	}{{o, []string{"guaranteeDays", "guaranteePeriod"}}, {g, []string{"days", "period"}}} {
		if v, ok := number(src.o, src.keys...); ok && days < 0 {
			var n int
			if json.Unmarshal([]byte(v), &n) == nil {
				days = n
			}
		}
	}
	if days < 0 && start != nil {
		if end := day(o, "guaranteeEndDate", "guaranteeExpiryDate", "guaranteeDate"); end != nil {
			days = int(end.Sub(*start).Hours() / 24)
		} else if end := day(g, "endDate", "expiryDate"); end != nil {
			days = int(end.Sub(*start).Hours() / 24)
		}
	}
	return min(max(days, 0), 365)
}

// Invoice is what is read from one of a job's invoices.
type Invoice struct {
	ID                               string
	Number, Amount, Currency, Status *string
	On                               *time.Time
}

// ReadInvoice reads an invoice (JobAdder's job invoice representations):
// its amount as written (a number's digits, or the text).
func ReadInvoice(record []byte) Invoice {
	o := object(record)
	inv := Invoice{ID: scalar(o, "invoiceId"), Number: firstText(o, "invoiceNumber", "number", "reference"), Currency: text(o, "currency"),
		Status: named(o, "status"), On: day(o, "invoiceDate", "date", "issuedDate", "dateIssued", "createdAt")}
	if inv.ID == "" {
		inv.ID = scalar(o, "id")
	}
	if v, ok := number(o, "amount", "total", "totalAmount", "value"); ok && v != "" {
		inv.Amount = &v
	}
	return inv
}

// InvoiceItems are the invoices in a response: the whole of a detail, or a
// listing's items ({"items": [...]} or an array).
func InvoiceItems(body []byte, detail bool) []json.RawMessage {
	if detail {
		if kindOf(body) == '{' {
			return []json.RawMessage{body}
		}
		return nil
	}
	if kindOf(body) == '[' {
		list, _ := items(body)
		return list
	}
	list, _ := items(object(body)["items"])
	return list
}

// Exact is an amount that can be added up exactly (digits, a point and at
// most two decimals; a credit's minus sign kept).
func Exact(amount string) bool {
	return amountText.MatchString(strings.TrimPrefix(amount, "-"))
}
