package candidates

// The candidate rules, as plain functions on plain values: no database, no
// HTTP. Everything here is unit-tested in domain_test.go.

import (
	"fmt"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/classification"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/personname"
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

	// In normal capitals: "DANA LIM" is kept as "Dana Lim" (personname).
	p.FirstName, p.LastName = squeeze(p.FirstName), squeeze(p.LastName)
	whole := p.FirstName + " " + p.LastName
	p.FirstName, p.LastName = personname.TidyIn(p.FirstName, whole), personname.TidyIn(p.LastName, whole)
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
		long(fmt.Sprintf("skills[%d]", i), &s, maxSkill)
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
	maxSkill          = 60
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
