package candidates

// The candidate rules, as plain functions on plain values: no database, no
// HTTP. Everything here is unit-tested in domain_test.go.

import (
	"fmt"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/classification"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// Work authorization statuses and bases (mirroring the contract's enums).
const (
	WorkAuthLocal         = "local"
	WorkAuthExpatEligible = "expat_eligible"
	WorkAuthRequiresVisa  = "requires_visa"
)

// Profile is everything about a candidate except salary details.
type Profile struct {
	FirstName          string
	LastName           string
	Email              *string
	Phone              *string
	AltEmail           *string // a second email (alternate); never the same as Email
	AltPhone           *string // a second phone number (alternate, secondary)
	Nationality        *string
	ResidenceCountry   *string // ISO code; nil = not known (NA)
	LinkedinURL        *string // https://www.linkedin.com/in/...
	Availability       *string // looking, passive, not_looking, placed; nil = not set
	WorkAuthorization  *WorkAuthorization
	NoticePeriod       *NoticePeriod
	Industry           *string
	IndustrySelections *classification.Selections
	Specialization     *string
	CurrentTitle       *string
	CurrentCompany     *string
	Location           *string
	Source             *string
	Tags               []string // your own labels, e.g. relocate
	Skills             []string
	Certifications     []string // e.g. PMP, ACCA
}

// WorkAuthorization says whether the candidate can work here, and why.
type WorkAuthorization struct {
	Status string  // local | expat_eligible | requires_visa
	Basis  *string // rp_t | permanent_resident | spouse_visa | other; only for expat_eligible
	Note   *string
}

// NoticePeriod is how long the candidate must wait before starting. Value 0
// means immediately.
type NoticePeriod struct {
	Value int
	Unit  string // day | week | month
}

// Candidate is a stored candidate.
type Candidate struct {
	ID      string
	Version int
	Profile Profile
	OwnerID *string // the recruiter they belong to; nil for none
	// AvailabilitySince is when the status (Profile.Availability) was last set.
	AvailabilitySince *time.Time
	// WorkAuthSuggestion was read from their CV (shown while none is set).
	WorkAuthSuggestion *WorkAuthSuggestion
	CreatedAt          time.Time
	UpdatedAt          time.Time
}

// View is a candidate as one particular user may see it.
type View struct {
	Candidate
	History      History
	Compensation *Compensation // nil when none is recorded or the user may not see it
	// CompensationRestricted is true when the user lacks permission to see
	// salary details; the API then omits them and says so.
	CompensationRestricted bool
	OwnerName              *string
	// CVSuggestions is what a CV says against values a person set (nil
	// where not worked out).
	CVSuggestions []CVSuggestion
}

// Change is one field of a partial update. Set is false when the client did
// not send the field (leave it alone); for pointer types a nil Value clears it.
type Change[T any] struct {
	Set   bool
	Value T
}

// ProfilePatch is a partial update of a Profile.
type ProfilePatch struct {
	FirstName          Change[string]
	LastName           Change[string]
	Email              Change[*string]
	Phone              Change[*string]
	AltEmail           Change[*string]
	AltPhone           Change[*string]
	Nationality        Change[*string]
	ResidenceCountry   Change[*string]
	LinkedinURL        Change[*string]
	Availability       Change[*string]
	WorkAuthorization  Change[*WorkAuthorization]
	NoticePeriod       Change[*NoticePeriod]
	Industry           Change[*string]
	IndustrySelections *classification.Selections
	Specialization     Change[*string]
	CurrentTitle       Change[*string]
	CurrentCompany     Change[*string]
	Location           Change[*string]
	Source             Change[*string]
	Tags               Change[[]string]
	Skills             Change[[]string]
	Certifications     Change[[]string]
}

// Apply returns p with the patch's fields replaced.
func (pp ProfilePatch) Apply(p Profile) Profile {
	apply(&p.FirstName, pp.FirstName)
	apply(&p.LastName, pp.LastName)
	apply(&p.Email, pp.Email)
	apply(&p.Phone, pp.Phone)
	apply(&p.AltEmail, pp.AltEmail)
	apply(&p.AltPhone, pp.AltPhone)
	apply(&p.Nationality, pp.Nationality)
	apply(&p.ResidenceCountry, pp.ResidenceCountry)
	apply(&p.LinkedinURL, pp.LinkedinURL)
	apply(&p.Availability, pp.Availability)
	apply(&p.WorkAuthorization, pp.WorkAuthorization)
	apply(&p.NoticePeriod, pp.NoticePeriod)
	apply(&p.Industry, pp.Industry)
	p.IndustrySelections = pp.IndustrySelections
	apply(&p.Specialization, pp.Specialization)
	apply(&p.CurrentTitle, pp.CurrentTitle)
	apply(&p.CurrentCompany, pp.CurrentCompany)
	apply(&p.Location, pp.Location)
	apply(&p.Source, pp.Source)
	apply(&p.Tags, pp.Tags)
	apply(&p.Skills, pp.Skills)
	apply(&p.Certifications, pp.Certifications)
	return p
}

func apply[T any](field *T, c Change[T]) {
	if c.Set {
		*field = c.Value
	}
}

// NormalizeProfile tidies a profile (trims spaces, lower-cases the email,
// formats the phone number internationally) and checks the rules that the
// contract's schemas cannot express. phoneRegion is the country assumed for
// numbers written without a country code, e.g. "MY".
func NormalizeProfile(p Profile, phoneRegion string) (Profile, apperr.FieldErrors) {
	var errs apperr.FieldErrors

	p.FirstName = squeeze(p.FirstName)
	p.LastName = squeeze(p.LastName)
	if p.FirstName == "" {
		errs.Add("firstName", "is required")
	}

	p.Email, p.AltEmail = normalEmail(p.Email, "email", &errs), normalEmail(p.AltEmail, "altEmail", &errs)
	p.Phone, p.AltPhone = normalPhone(p.Phone, "phone", phoneRegion, &errs), normalPhone(p.AltPhone, "altPhone", phoneRegion, &errs)
	if p.AltEmail != nil && p.Email != nil && *p.AltEmail == *p.Email {
		errs.Add("altEmail", "is the same as the email")
	}
	if p.AltPhone != nil && p.Phone != nil && *p.AltPhone == *p.Phone {
		errs.Add("altPhone", "is the same as the phone")
	}

	if l := trimmedOrNil(p.LinkedinURL); l != nil {
		normal, ok := linkedin.Normalize(*l)
		if !ok {
			errs.Add("linkedinUrl", "is not a LinkedIn profile address, e.g. linkedin.com/in/name")
		}
		p.LinkedinURL = &normal
	} else {
		p.LinkedinURL = nil
	}
	if p.Nationality != nil {
		n := strings.ToUpper(strings.TrimSpace(*p.Nationality))
		p.Nationality = &n
	}

	if wa := p.WorkAuthorization; wa != nil {
		wa.Note = trimmedOrNil(wa.Note)
		switch {
		case wa.Status == WorkAuthExpatEligible && wa.Basis == nil:
			errs.Add("workAuthorization.basis", "is required for expat_eligible (rp_t, permanent_resident, spouse_visa or other)")
		case wa.Status != WorkAuthExpatEligible && wa.Basis != nil:
			errs.Add("workAuthorization.basis", "only applies when status is expat_eligible")
		}
	}

	for _, f := range []**string{&p.Industry, &p.Specialization, &p.CurrentTitle, &p.CurrentCompany, &p.Location} {
		*f = trimmedOrNil(*f)
	}
	p.Tags = CleanLabels(p.Tags)
	p.Skills = CleanLabels(p.Skills)
	p.Certifications = CleanLabels(p.Certifications)
	checkLengths(p, &errs)
	return p, errs
}

// checkLengths applies the contract's (and the database's) limits, for
// profiles that do not come through the API, such as one read from a CV.
func checkLengths(p Profile, errs *apperr.FieldErrors) {
	long := func(field string, v *string, maxRunes int) {
		if v != nil && utf8.RuneCountInString(*v) > maxRunes {
			errs.Add(field, fmt.Sprintf("must be at most %d characters", maxRunes))
		}
	}
	long("firstName", &p.FirstName, 100)
	long("lastName", &p.LastName, 100)
	long("email", p.Email, 254)
	long("altEmail", p.AltEmail, 254)
	long("linkedinUrl", p.LinkedinURL, 300)
	long("industry", p.Industry, 100)
	long("specialization", p.Specialization, 100)
	long("currentTitle", p.CurrentTitle, 200)
	long("currentCompany", p.CurrentCompany, 200)
	long("location", p.Location, 200)
	if len(p.Skills) > maxSkills {
		errs.Add("skills", "must be at most 100")
	}
	if len(p.Tags) > maxTags {
		errs.Add("tags", "must be at most 50")
	}
	for i, s := range p.Skills {
		long(fmt.Sprintf("skills[%d]", i), &s, 60)
	}
	for i, t := range p.Tags {
		long(fmt.Sprintf("tags[%d]", i), &t, 60)
	}
	if len(p.Certifications) > maxCertifications {
		errs.Add("certifications", "must be at most 50")
	}
	for i, c := range p.Certifications {
		long(fmt.Sprintf("certifications[%d]", i), &c, 100)
	}
}

// FullName joins first and last name.
func FullName(p Profile) string {
	return strings.TrimSpace(p.FirstName + " " + p.LastName)
}

// squeeze trims and collapses runs of whitespace to one space.
func squeeze(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// linesOrNil tidies text kept line by line (a job's duties): spaces squeezed
// in each line, blank lines between them at most one, none at the ends.
func linesOrNil(s *string) *string {
	if s == nil {
		return nil
	}
	var out []string
	for _, line := range strings.Split(strings.ReplaceAll(*s, "\r", ""), "\n") {
		line = squeeze(line)
		if line == "" && (len(out) == 0 || out[len(out)-1] == "") {
			continue
		}
		out = append(out, line)
	}
	t := strings.TrimSpace(strings.Join(out, "\n"))
	if t == "" {
		return nil
	}
	return &t
}

func trimmedOrNil(s *string) *string {
	if s == nil {
		return nil
	}
	t := squeeze(*s)
	if t == "" {
		return nil
	}
	return &t
}

// How many skills, tags and certifications a profile may hold.
const (
	maxSkills         = 100
	maxTags           = 50
	maxCertifications = 50
)

// CleanLabels tidies tags or skills: spaces squeezed, empty ones dropped, and
// duplicates ignoring case removed (the first spelling is kept). Never nil.
func CleanLabels(labels []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, l := range labels {
		l = squeeze(l)
		key := strings.ToLower(l)
		if l == "" || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, l)
	}
	return out
}

// normalEmail is an email trimmed and lower case (nil when empty); one that
// is not an address is said for field.
func normalEmail(v *string, field string, errs *apperr.FieldErrors) *string {
	v = trimmedOrNil(v)
	if v == nil {
		return nil
	}
	email := strings.ToLower(*v)
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		errs.Add(field, "is not a valid email address")
	}
	return &email
}

// SameName reports whether two names are one person's as people write them
// (the one duplicate check: the same phone joins only when the names agree,
// 1.192.0). Order, case and accents aside; without bin, binti, bt, b., a/l,
// a/p, s/o, d/o, anak and a title before the name (Encik, Dr, Haji); Mohd
// for Muhammad; an initial for a name ("M. Farid" is "Muhammad Farid"); a
// name written as one word or two ("Nurulhuda", "Nurul Huda"). Every word of
// the shorter name must be one of the longer's (a chat saved as "Mei" is Tan
// Mei Ling), and one of them a whole name that is more than a common first
// part (Muhammad, Nur, Siti alone are too many people). An empty name agrees
// with none.
func SameName(a, b string) bool {
	x, y := nameWords(a), nameWords(b)
	if len(x) == 0 || len(y) == 0 {
		return false
	}
	if strings.Join(x, "") == strings.Join(y, "") && len(strings.Join(x, "")) > 1 && hasStrongWord(x) {
		return true
	}
	x, y = joinSplitWords(x, y), joinSplitWords(y, x)
	if len(x) > len(y) {
		x, y = y, x
	}
	used := make([]bool, len(y))
	matched := make([]bool, len(x))
	strong := false
	// Whole words first, then initials against what is left.
	for i, w := range x {
		for j, v := range y {
			if !used[j] && w == v {
				used[j], matched[i] = true, true
				strong = strong || (len([]rune(w)) > 1 && !commonFirstPart[w])
				break
			}
		}
	}
	for i, w := range x {
		for j, v := range y {
			if !matched[i] && !used[j] && initialOf(w, v) {
				used[j], matched[i] = true, true
				break
			}
		}
		if !matched[i] {
			return false
		}
	}
	return strong
}

// nameWords are a name's words for SameName: folded to lower case without
// accents or punctuation, with connectors and leading titles left out, and
// Muhammad's short forms as Muhammad.
func nameWords(name string) []string {
	name = sonOf.ReplaceAllString(strings.ToLower(name), " ")
	var b strings.Builder
	for _, r := range norm.NFKD.String(name) {
		switch {
		case unicode.Is(unicode.Mn, r):
		case unicode.IsLetter(r):
			b.WriteRune(r)
		case r == '\'' || r == '’': // Dato' and O'Neil: one word
		default:
			b.WriteByte(' ')
		}
	}
	var out []string
	for i, w := range strings.Fields(b.String()) {
		switch {
		case len(out) == 0 && nameTitles[w]:
		case nameConnectors[w], w == "b" && i > 0:
		default:
			if same, ok := nameForms[w]; ok {
				w = same
			}
			out = append(out, w)
		}
	}
	return out
}

// sonOf is "son of" and "daughter of" as Malaysian Indian names write it
// (a/l, a/p, s/o, d/o), with or without spaces around the slash.
var sonOf = regexp.MustCompile(`(^|[^\p{L}])(a|s|d)\s*/\s*(l|p|o)([^\p{L}]|$)`)

var (
	nameConnectors = map[string]bool{"bin": true, "binti": true, "binte": true, "bte": true, "bt": true, "bn": true, "ibn": true, "anak": true, "ak": true}
	nameTitles     = map[string]bool{
		"dr": true, "mr": true, "mrs": true, "ms": true, "miss": true, "mdm": true, "madam": true, "encik": true, "en": true, "puan": true,
		"pn": true, "cik": true, "tuan": true, "hj": true, "haji": true, "hjh": true, "hajah": true, "hajjah": true, "dato": true,
		"datuk": true, "datin": true, "ir": true, "prof": true, "sir": true,
	}
	nameForms = map[string]string{
		"mohd": "muhammad", "muhd": "muhammad", "md": "muhammad", "mhd": "muhammad", "mohamad": "muhammad", "mohammad": "muhammad",
		"mohamed": "muhammad", "mohammed": "muhammad", "muhamad": "muhammad", "muhammed": "muhammad", "abd": "abdul", "noor": "nur", "nor": "nur",
	}
	// commonFirstPart: names so many people start with that agreeing on one alone says little.
	commonFirstPart = map[string]bool{
		"muhammad": true, "nur": true, "nurul": true, "siti": true, "abdul": true, "wan": true, "nik": true, "che": true,
		"syed": true, "sharifah": true, "tengku": true, "raja": true, "megat": true, "puteri": true,
	}
)

// hasStrongWord: a whole word more than a common first part.
func hasStrongWord(words []string) bool {
	for _, w := range words {
		if len([]rune(w)) > 1 && !commonFirstPart[w] {
			return true
		}
	}
	return false
}

// initialOf: one of the two is an initial and the other starts with it.
func initialOf(a, b string) bool {
	ra, rb := []rune(a), []rune(b)
	return (len(ra) == 1 && ra[0] == rb[0]) || (len(rb) == 1 && rb[0] == ra[0])
}

// joinSplitWords is words with two neighbours that other writes as one word
// put together ("mei", "ling" against "meiling").
func joinSplitWords(words, other []string) []string {
	in := map[string]bool{}
	for _, w := range other {
		in[w] = true
	}
	out := make([]string, 0, len(words))
	for i := 0; i < len(words); i++ {
		if i+1 < len(words) && in[words[i]+words[i+1]] && !in[words[i]] {
			out = append(out, words[i]+words[i+1])
			i++
			continue
		}
		out = append(out, words[i])
	}
	return out
}
