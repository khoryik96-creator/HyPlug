package jobadder

// What is read from a JobAdder company (1.271.0): its name, website and
// phone as before, and what else HyPlug keeps of a company: its LinkedIn
// page (wherever the record gives one), its place, its industry's words, and
// what its category in HyPlug would be, from its status and client fields
// there or a signed terms file. What someone chose on the Waiting list (the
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

// The categories a new agency's list starts with (settings): what the words
// of JobAdder's status say.
const (
	vipClient         = "vip_client"
	signedClient      = "signed_client"
	prospectiveClient = "prospective_client"
)

// Category is one of the agency's company categories (Settings).
type Category struct{ Key, Label string }

// Company is what is read from a company record.
type Company struct {
	Name                   *string
	Website, Phone         *string
	CreatedAt              *time.Time
	LinkedinURL, Industry  *string
	Address, City, Country *string // Country: a two-letter code
	Size, About            *string // chosen on the Waiting list only
	Statuses               []string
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
	from = append(from, o["website"], o["url"], o["webSite"], object(o["primaryAddress"])["url"])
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

// clientField is a custom field's name that says what kind of client a
// company is ("Client type", "Account tier"), clientFlag one that asks it
// with a yes ("VIP", "Signed terms?").
var (
	clientField = regexp.MustCompile(`(?i)\b(client|company|account|customer|relationship)\b.*\b(type|status|tier|category|level|class|classification|rank|rating|stage|segment)\b|^\s*(type|status|tier|category|classification|segment)\s*$`)
	clientFlag  = regexp.MustCompile(`(?i)^\W*((is )?(a )?(vip|key account)|(signed|is|current|active)\b.*\b(client|customer|terms|agreement|tob)|(client|customer|terms|agreement|tob)\b.*\bsigned)\b[^a-z]*(client|customer|account)?\W*$`)
	yes         = regexp.MustCompile(`(?i)^\s*(yes|y|true|1|signed)\s*$`)
)

// clientWords are the words of a record that say what kind of client the
// company is: its status, then its type or category, then its custom fields
// about that.
func clientWords(o map[string]json.RawMessage) []string {
	var out []string
	add := func(s *string) {
		if s != nil && strings.TrimSpace(*s) != "" {
			out = append(out, strings.TrimSpace(*s))
		}
	}
	for _, k := range []string{"status", "type", "companyType", "category", "classification", "rating", "tier", "tags", "labels"} {
		add(firstNamed(o, k))
	}
	custom, _ := items(o["custom"])
	for _, c := range custom {
		f := object(c)
		name, value := ptr(named(f, "name")), customValue(f["value"])
		switch {
		case clientFlag.MatchString(name) && yes.MatchString(value):
			add(&name)
		case clientField.MatchString(name):
			add(&value)
		}
	}
	return out
}

// customValue is a custom field's value in words (a list's joined, a yes or no).
func customValue(v json.RawMessage) string {
	switch strings.TrimSpace(string(v)) {
	case "true":
		return "yes"
	case "false", "null", "":
		return ""
	}
	return ptr(firstNamed(map[string]json.RawMessage{"v": v}, "v"))
}

// What the words of a status say, besides one of the agency's own categories.
var (
	saysVIP      = regexp.MustCompile(`(?i)\b(vip|key (account|client|customer)s?)\b`)
	saysProspect = regexp.MustCompile(`(?i)\b(prospect(s|ive)?|potential|leads?|target(ed)?|cold|warm|hot|new business|to be signed|negotiat\w*)\b`)
	saysSigned   = regexp.MustCompile(`(?i)\b(signed|clients?|customers?|terms agreed|retained)\b`)
	saysNot      = regexp.MustCompile(`(?i)\b(not?|non|un-?signed|never|former|ex|past|previous|old|lost|inactive|in-active|dormant|archived?|closed|expired|terminated|do not|don.?t|blacklist(ed)?|competitor|supplier|vendor|candidate)\b`)
)

// statusSays is the category one status names ("" none), and whether it says
// the company is no client of any kind now.
func statusSays(words string, list []Category) (key string, not bool) {
	has := func(key string) bool { return slices.ContainsFunc(list, func(c Category) bool { return c.Key == key }) }
	for _, c := range list {
		if sameWords(c.Label, words) {
			return c.Key, false
		}
	}
	switch {
	case saysNot.MatchString(words):
		return "", true
	case saysVIP.MatchString(words) && has(vipClient):
		return vipClient, false
	case saysProspect.MatchString(words) && has(prospectiveClient):
		return prospectiveClient, false
	case saysSigned.MatchString(words) && !saysProspect.MatchString(words) && has(signedClient):
		return signedClient, false
	}
	return "", false
}

func sameWords(a, b string) bool {
	fold := func(s string) string { return strings.Join(strings.FieldsFunc(strings.ToLower(s), notWord), " ") }
	return fold(a) != "" && fold(a) == fold(b)
}

func notWord(r rune) bool {
	return (r < 'a' || r > 'z') && (r < '0' || r > '9') && r <= 0x7f
}

// CategoryIn is the company's category in HyPlug (a key of the agency's
// list; "" none): the one chosen on the Waiting list, else what its status
// and client fields in JobAdder say (VIP above signed, signed above any
// other), else a signed client when JobAdder keeps its signed terms and says
// nothing against it.
func (c Company) CategoryIn(list []Category, files []CompanyFile) string {
	key, _ := c.categoryFrom(list, files)
	return key
}

// categoryFrom is CategoryIn, and the words or file it was read from ("":
// chosen on the Waiting list, or none).
func (c Company) categoryFrom(list []Category, files []CompanyFile) (key, from string) {
	if c.CategoryChosen {
		return ptr(c.Category), ""
	}
	never := false
	for _, words := range c.Statuses {
		said, not := statusSays(words, list)
		never = never || not
		if said != key && (key == "" || said == vipClient || said == signedClient && key != vipClient) {
			key, from = said, words
		}
	}
	if key != "" || never || !slices.ContainsFunc(list, func(c Category) bool { return c.Key == signedClient }) {
		return key, from
	}
	if i := slices.IndexFunc(files, CompanyFile.SignedTerms); i >= 0 {
		return signedClient, files[i].Name
	}
	return "", ""
}

// CompanyFile is a file JobAdder keeps of a company: its name and type
// there (Terms, or Other).
type CompanyFile struct{ Name, Kind string }

// The files' names that say what they are, their underscores and dashes
// read as spaces.
var (
	termsName    = regexp.MustCompile(`(?i)\b(terms|t ?& ?c|tob|agreements?|msa|service contract|fee schedule)\b`)
	benefitsName = regexp.MustCompile(`(?i)\b(benefits?|medical|insurance|leave policy|employee handbook|staff handbook)\b`)
	draftName    = regexp.MustCompile(`(?i)\b(draft|unsigned|not signed|template|blank|proposed|sample)\b`)
)

func (f CompanyFile) words() string {
	return strings.NewReplacer("_", " ", "-", " ", ".", " ").Replace(f.Name)
}

// Section is which of a company's documents in HyPlug the file goes with:
// its terms, its benefits, or its other documents.
func (f CompanyFile) Section() string {
	switch {
	case strings.EqualFold(f.Kind, "Terms"):
		return "terms"
	case benefitsName.MatchString(f.words()):
		return "benefits"
	case termsName.MatchString(f.words()):
		return "terms"
	}
	return "other"
}

// SignedTerms says the file is a client's terms of business, not a draft.
func (f CompanyFile) SignedTerms() bool {
	return f.Section() == "terms" && !draftName.MatchString(f.words())
}
