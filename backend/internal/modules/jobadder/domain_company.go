package jobadder

// What is read from a JobAdder company (1.271.0): its name, website and
// phone as before, and what else HyPlug keeps of a company: its LinkedIn
// page (from its links, website or a custom field for it), its place, its
// industry's words, and what says what its category in HyPlug would be
// (domain_company_category.go). What someone chose on the Waiting list (the
// hyplug member) wins, also when they emptied it.

import (
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// Company is what is read from a company record.
type Company struct {
	Name                   *string
	Website, Phone         *string
	CreatedAt              *time.Time
	LinkedinURL, Industry  *string
	Address, City, Country *string // Country: a two-letter code
	Size, About            *string // chosen on the Waiting list only
	Statuses               []heard
	Category               *string // chosen on the Waiting list
	CategoryChosen         bool
}

// companyChoices are a company's fields an edit keeps in the hyplug member:
// JobAdder has none like them, or gives them in several places.
var companyChoices = []string{"category", "linkedinUrl", "industry", "size", "address", "city", "country", "about"}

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
	c.LinkedinURL = companyLinkedin(o)
	if companyPage.MatchString(ptr(c.Website)) { // its LinkedIn page, written as its website: it has no website of its own
		c.Website = nil
	}
	c.Industry = firstNamed(o, "industry", "industries", "sector")
	if len(addr) == 0 {
		addr = object(o["address"])
	}
	c.Address, c.City, c.Country = street(addr), named(addr, "city"), countryOf(addr)
	c.Statuses = clientWords(o)
	c.choose(object(o[hyplugMember]))
	return c
}

// choose puts in what someone chose on the Waiting list.
func (c *Company) choose(chosen map[string]json.RawMessage) {
	into := map[string]**string{"category": &c.Category, "linkedinUrl": &c.LinkedinURL, "industry": &c.Industry, "size": &c.Size,
		"address": &c.Address, "city": &c.City, "country": &c.Country, "about": &c.About}
	for _, f := range companyChoices {
		if _, ok := chosen[f]; ok {
			*into[f] = text(chosen, f)
			c.CategoryChosen = c.CategoryChosen || f == "category"
		}
	}
}

// companyPage finds a LinkedIn company page in a field, companyPageField a
// custom field for it by its name.
var (
	companyPage      = regexp.MustCompile(`(?i)linkedin\.com\\?/company\\?/[^"'\\/?#\s<>]+`)
	companyPageField = regexp.MustCompile(`(?i)linked\W?in`)
)

// companyLinkedin is the company's LinkedIn page: from its links, its
// website or a custom field for it. Never from its other words: a summary
// may name its parent's page or a customer's, and it would be found in
// HyPlug as that company.
func companyLinkedin(o map[string]json.RawMessage) *string {
	from := [][]byte{object(o["social"])["linkedin"], o["social"], o["linkedin"], o["linkedIn"], o["linkedinUrl"], o["linkedInUrl"]}
	custom, _ := items(o["custom"])
	for _, c := range custom {
		if f := object(c); companyPageField.MatchString(ptr(named(f, "name"))) {
			from = append(from, f["value"])
		}
	}
	from = append(from, o["website"], o["url"], o["webSite"], object(o["primaryAddress"])["url"], object(o["primaryAddress"])["website"])
	for _, from := range from {
		if found := companyPage.Find(from); found != nil {
			if page, ok := linkedin.Normalize(strings.ReplaceAll(string(found), `\`, "")); ok {
				return &page
			}
		}
	}
	return nil
}

// street is an address's lines, with its postcode and state (its city and
// country have fields of their own); nil when it gives no street.
func street(addr map[string]json.RawMessage) *string {
	var parts []string
	if list, _ := items(addr["street"]); len(list) > 0 {
		for _, l := range list {
			if s := text(map[string]json.RawMessage{"v": l}, "v"); s != nil {
				parts = append(parts, strings.TrimSpace(*s))
			}
		}
	} else if s := firstText(addr, "street", "street1", "address1"); s != nil {
		parts = append(parts, strings.TrimSpace(*s))
		if s := firstText(addr, "street2", "address2"); s != nil {
			parts = append(parts, strings.TrimSpace(*s))
		}
	}
	parts = slices.DeleteFunc(parts, func(s string) bool { return s == "" })
	if len(parts) == 0 {
		return nil
	}
	for _, k := range []string{"postalCode", "state"} {
		if s := named(addr, k); s != nil {
			parts = append(parts, strings.TrimSpace(*s))
		}
	}
	return opt(strings.Join(parts, ", "))
}

func countryOf(addr map[string]json.RawMessage) *string {
	for _, k := range []string{"countryCode", "country"} {
		if s := named(addr, k); s != nil {
			if code := country.Code(*s); code != "" {
				return &code
			}
		}
	}
	return nil
}
