package jobadder

// A JobAdder company's category in HyPlug (1.271.0), as pure functions: read
// from its status, client fields and tags there, else from its signed terms;
// and which of its documents in HyPlug each of its files goes with.

import (
	"encoding/json"
	"regexp"
	"slices"
	"strings"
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

func hasCategory(list []Category, key string) bool {
	return slices.ContainsFunc(list, func(c Category) bool { return c.Key == key })
}

// heard is one thing a record says of what kind of client its company is.
type heard struct {
	words string
	tag   bool // one of its tags: those are of anything, so only one about clients says it is none
	no    bool // a yes or no field ("Signed terms?") answered no
}

// clientField is a custom field's name that says what kind of client a
// company is ("Client type", "Account tier"), clientFlag one that asks it
// with a yes or no ("VIP", "Signed terms?").
var (
	clientField = regexp.MustCompile(`(?i)\b(client|company|account|customer|relationship)\b.*\b(type|status|tier|category|level|class|classification|rank|rating|stage|segment)\b|^\s*(type|status|tier|category|classification|segment)\s*$`)
	clientFlag  = regexp.MustCompile(`(?i)^\W*((is )?(a )?(vip|key account)|(signed|is|current|active)\b.*\b(client|customer|terms|agreement|tob)|(client|customer|terms|agreement|tob)\b.*\bsigned)\b[^a-z]*(client|customer|account)?\W*$`)
	yes         = regexp.MustCompile(`(?i)^\s*(yes|y|true|1|signed)\s*$`)
	no          = regexp.MustCompile(`(?i)^\s*(no|n|false|0|none|not yet|unsigned|not signed)\s*$`)
)

// clientWords are what a record says of the kind of client the company is:
// its status, then its type or category, its tags, then its custom fields
// about that; each item of a list by itself.
func clientWords(o map[string]json.RawMessage) []heard {
	var out []heard
	add := func(h heard, words ...string) {
		for _, w := range words {
			if h.words = strings.TrimSpace(w); h.words != "" {
				out = append(out, h)
			}
		}
	}
	for _, k := range []string{"status", "type", "companyType", "category", "classification", "rating", "tier"} {
		add(heard{}, eachNamed(o[k])...)
	}
	for _, k := range []string{"tags", "labels"} {
		for _, s := range eachNamed(o[k]) {
			add(heard{tag: true}, strings.FieldsFunc(s, func(r rune) bool { return strings.ContainsRune(",;|", r) })...)
		}
	}
	custom, _ := items(o["custom"])
	for _, c := range custom {
		f := object(c)
		name, values := ptr(named(f, "name")), eachNamed(f["value"])
		switch flag := clientFlag.MatchString(name); {
		case flag && slices.ContainsFunc(values, yes.MatchString):
			add(heard{}, name)
		case flag && slices.ContainsFunc(values, no.MatchString):
			add(heard{no: true}, name)
		case clientField.MatchString(name) && strings.TrimSpace(string(f["value"])) != "false": // a box not ticked says nothing
			add(heard{}, values...)
		}
	}
	return out
}

// eachNamed are a value's words: its own, or each item's of a list (a yes or
// no as such; none: it says nothing).
func eachNamed(v json.RawMessage) []string {
	switch strings.TrimSpace(string(v)) {
	case "true":
		return []string{"yes"}
	case "false":
		return []string{"no"}
	}
	if s := named(map[string]json.RawMessage{"v": v}, "v"); s != nil {
		return []string{*s}
	}
	var out []string
	list, _ := items(v)
	for _, it := range list {
		if s := named(map[string]json.RawMessage{"v": it}, "v"); s != nil {
			out = append(out, *s)
		}
	}
	return out
}

// What the words of a status say, besides one of the agency's own categories.
var (
	saysVIP      = regexp.MustCompile(`(?i)\b(vip|key (account|client|customer)s?)\b`)
	saysProspect = regexp.MustCompile(`(?i)\b(prospect(s|ive)?|potential|leads?|target(ed)?|cold|warm|hot|new business|to be signed|negotiat\w*)\b`)
	saysSigned   = regexp.MustCompile(`(?i)\b(signed|clients?|customers?|terms agreed|retained)\b`)
	saysUnsigned = regexp.MustCompile(`(?i)\b(un-?signed|(not|never)( yet)?( been)? signed( yet)?|(no|without) (signed )?(terms|agreement|tob)( signed)?|terms not (yet )?(agreed|signed))\b`)
	saysNotVIP   = regexp.MustCompile(`(?i)\b(not|non)[ -]+(an? )?(vip|key account)( (client|customer))?\b`)
	saysNot      = regexp.MustCompile(`(?i)\b(not?|non|never|former|ex|past|previous|old|lost|inactive|in-active|dormant|archived?|closed|expired|terminated|do not|don.?t|blacklist(ed)?|competitor|supplier|vendor|candidate)\b`)
	ofClients    = regexp.MustCompile(`(?i)\b(clients?|customers?|accounts?|signed|terms|vip)\b`)
)

// said is what one status says: the category it names ("" none), and what
// it says against one.
type said struct {
	key      string
	unsigned bool // its terms are not signed: no signed client, though it may be a prospect
	none     bool // it is no client of any kind now
}

func statusSays(h heard, list []Category) said {
	for _, c := range list {
		if sameWords(c.Label, h.words) { // the agency's own "Former client" is that, and no signed client
			ours := slices.Contains([]string{vipClient, signedClient, prospectiveClient}, c.Key)
			return said{key: c.Key, none: !ours && saysNot.MatchString(h.words)}
		}
	}
	out := said{unsigned: saysUnsigned.MatchString(h.words)}
	words := saysNotVIP.ReplaceAllString(saysUnsigned.ReplaceAllString(h.words, " "), " ") // no VIP may be signed
	switch prospect := saysProspect.MatchString(words); {
	case saysNot.MatchString(words):
		out.none = !h.tag || ofClients.MatchString(words)
	case saysVIP.MatchString(words) && hasCategory(list, vipClient):
		out.key = vipClient
	case prospect && hasCategory(list, prospectiveClient):
		out.key = prospectiveClient
	case saysSigned.MatchString(words) && !prospect && !out.unsigned && hasCategory(list, signedClient):
		out.key = signedClient
	}
	return out
}

func sameWords(a, b string) bool {
	fold := func(s string) string { return strings.Join(strings.FieldsFunc(strings.ToLower(s), notWord), " ") }
	return fold(a) != "" && fold(a) == fold(b)
}

func notWord(r rune) bool {
	return (r < 'a' || r > 'z') && (r < '0' || r > '9') && r <= 0x7f
}

// CategoryIn is the company's category in HyPlug (a key of the agency's
// list; "" none): the one chosen on the Waiting list, else what its status,
// client fields and tags in JobAdder say (VIP above signed, signed above any
// other; one that says it is no client now takes away signed and
// prospective), else a signed client when JobAdder keeps its signed terms
// and says nothing against it.
func (c Company) CategoryIn(list []Category, files []CompanyFile) string {
	key, _ := c.categoryFrom(list, files)
	return key
}

// categoryFrom is CategoryIn, and the words or file it was read from ("":
// chosen on the Waiting list, or none).
func (c Company) categoryFrom(list []Category, files []CompanyFile) (key, from string) {
	if c.CategoryChosen {
		if key = ptr(c.Category); !hasCategory(list, key) { // taken out of Settings since: none
			return "", ""
		}
		return key, ""
	}
	unsigned, none := false, false
	says := make([]said, len(c.Statuses))
	for i, h := range c.Statuses {
		if h.no {
			unsigned = unsigned || !saysVIP.MatchString(h.words) // no VIP may be a signed client
			continue
		}
		says[i] = statusSays(h, list)
		unsigned, none = unsigned || says[i].unsigned, none || says[i].none
	}
	for i, s := range says {
		if s.key == "" || s.key == signedClient && (unsigned || none) || s.key == prospectiveClient && none {
			continue
		}
		if key == "" || s.key == vipClient && key != vipClient || s.key == signedClient && key != vipClient && key != signedClient {
			key, from = s.key, c.Statuses[i].words
		}
	}
	if key != "" || unsigned || none || !hasCategory(list, signedClient) {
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
// read as spaces. clearTerms are terms whatever else the name says (the
// client may be an insurer), termsName may be of something else, and
// otherTerms are agreements that say nothing of a client's terms.
var (
	clearTerms   = regexp.MustCompile(`(?i)\b(terms of (business|service|engagement|trade)|tob|msa|fee schedule|(services?|recruit\w*|agency|fees?|staffing|search|placements?|client) (agreements?|contracts?))\b`)
	termsName    = regexp.MustCompile(`(?i)\b(terms|t ?& ?c|agreements?)\b`)
	otherTerms   = regexp.MustCompile(`(?i)\b(non ?disclosure|nda|confidential(ity)?|tenancy|lease|rental|loan|employ(ment|ees?)|share ?holders?|non ?compete|settlement|data (processing|protection|sharing))\b`)
	benefitsName = regexp.MustCompile(`(?i)\b(benefits?|medical|insurance|leave policy|employee handbook|staff handbook)\b`)
	draftName    = regexp.MustCompile(`(?i)\b(draft|unsigned|not signed|template|blank|proposed|sample)\b`)
)

func (f CompanyFile) words() string {
	return strings.NewReplacer("_", " ", "-", " ", ".", " ").Replace(f.Name)
}

// Section is which of a company's documents in HyPlug the file goes with:
// its terms, its benefits, or its other documents.
func (f CompanyFile) Section() string {
	switch words := f.words(); {
	case strings.EqualFold(f.Kind, "Terms"), clearTerms.MatchString(words):
		return "terms"
	case benefitsName.MatchString(words):
		return "benefits"
	case termsName.MatchString(words) && !otherTerms.MatchString(words):
		return "terms"
	}
	return "other"
}

// SignedTerms says the file is a client's terms of business, not a draft of
// them nor another agreement kept with them.
func (f CompanyFile) SignedTerms() bool {
	words := f.words()
	return f.Section() == "terms" && !draftName.MatchString(words) && (clearTerms.MatchString(words) || !otherTerms.MatchString(words))
}
