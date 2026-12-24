package jobadder

// The archive's CV check (1.206.0): each archive person's newest résumé,
// read with HyPlug's CV reader, set beside what JobAdder has for them,
// field by field. A field is fixed from the CV (used when they are brought
// in, unless an owner or admin skips it), flagged as a conflict (nothing
// changes unless one accepts it), or left as JobAdder has it. Plain
// functions on plain values, unit tested in domain_cvcheck_test.go.

import (
	"encoding/json"
	"slices"
	"strings"
	"time"
)

// The fields the check sorts.
const (
	FieldName     = "name"
	FieldTitle    = "title"
	FieldEmployer = "employer"
	FieldLocation = "location"
	FieldEmail    = "email"
	FieldPhone    = "phone"
)

// How a field is sorted.
const (
	KindFix      = "fix"      // the CV's is used (accepted until skipped)
	KindConflict = "conflict" // flagged: nothing changes until accepted
)

// Why.
const (
	ReasonEmpty    = "empty"    // JobAdder has none
	ReasonJunk     = "junk"     // JobAdder's is a file's name, an email, the placeholder
	ReasonFuller   = "fuller"   // the CV's has every word of JobAdder's, and more
	ReasonStyle    = "style"    // only capitals, spacing, order or punctuation differ
	ReasonNewer    = "newer"    // the CV is newer than JobAdder's last change
	ReasonMismatch = "mismatch" // the names do not match: often the wrong CV attached
)

// States of a sorted field.
const (
	StateAccepted = "accepted"
	StatePending  = "pending"
	StateSkipped  = "skipped"
)

// maxCheckValue is the longest value the check keeps (jobadder_cv_fix).
const maxCheckValue = 300

// CVValues are what a résumé's reading says of the person now: their name,
// email, phone, current job and location (as a CV's reading gives a
// candidate's), and when their latest job started ("YYYY" or "YYYY-MM").
type CVValues struct {
	FullName, Email, Phone, Title, Employer, Location *string
	LatestStart                                       string
}

// Check is one field sorted: JobAdder's value (nil: none) and the CV's.
type Check struct {
	Field, Kind, Reason string
	JobAdder            *string
	CV                  string
}

// SortFields sorts each field of a résumé's reading against JobAdder's
// (person, last changed there at person.LastActive). The name by SortName.
// When the names do not match, the résumé is likely someone else's: only
// the name is flagged, and nothing else of it is used. Otherwise the job
// title, employer and location are fixed when JobAdder has none, or when
// the CV is newer than JobAdder's last change (cvDate, the file's date in
// JobAdder; without one, the CV's latest job started after that change),
// as a newer CV keeps a candidate up to date; an email or phone is only
// ever filled, never replaced.
func SortFields(person Person, cv CVValues, cvDate *time.Time) []Check {
	var out []Check
	ja := nameOf(person)
	if cv.FullName != nil {
		if kind, reason, ok := SortName(ptr(ja), *cv.FullName); ok {
			out = append(out, Check{Field: FieldName, Kind: kind, Reason: reason, JobAdder: ja, CV: CleanCVName(*cv.FullName)})
			if kind == KindConflict {
				return out
			}
		}
	}
	newer := CVNewer(cvDate, cv.LatestStart, person.LastActive)
	for _, f := range []struct {
		field  string
		ja, cv *string
		fill   bool // only ever filled
	}{
		{FieldTitle, person.Title, cv.Title, false}, {FieldEmployer, person.Employer, cv.Employer, false},
		{FieldLocation, person.Place, cv.Location, false}, {FieldEmail, person.Email, cv.Email, true},
		{FieldPhone, phoneOf(person), cv.Phone, true},
	} {
		v := squeeze(ptr(f.cv))
		if v == "" || len([]rune(v)) > maxCheckValue {
			continue
		}
		old := squeeze(ptr(f.ja))
		switch {
		case old == "":
			out = append(out, Check{Field: f.field, Kind: KindFix, Reason: ReasonEmpty, JobAdder: nil, CV: v})
		case f.fill, strings.EqualFold(old, v), !newer:
		default:
			out = append(out, Check{Field: f.field, Kind: KindFix, Reason: ReasonNewer, JobAdder: cut300(f.ja), CV: v})
		}
	}
	return out
}

// CVNewer reports whether a résumé is newer than JobAdder's last change of
// the person (jaChanged; nil: JobAdder gave none, so it is): its date in
// JobAdder on or after the day before that change (attaching a résumé is
// itself a change), else, with no date, its latest job started in a month
// after that change's.
func CVNewer(cvDate *time.Time, latestStart string, jaChanged *time.Time) bool {
	switch {
	case jaChanged == nil:
		return true
	case cvDate != nil:
		return !cvDate.Before(jaChanged.Add(-24 * time.Hour))
	case len(latestStart) >= 4:
		month := jaChanged.UTC().Format("2006-01")
		return latestStart > month[:min(len(latestStart), len(month))]
	}
	return false
}

// nameOf is JobAdder's name for a person, as written (nil: none).
func nameOf(p Person) *string {
	if name := squeeze(p.FirstName + " " + p.LastName); name != "" {
		return cut300(&name)
	}
	return nil
}

// phoneOf is a person's mobile, else their phone.
func phoneOf(p Person) *string {
	if p.Mobile != nil && strings.TrimSpace(*p.Mobile) != "" {
		return p.Mobile
	}
	return p.Phone
}

func cut300(s *string) *string {
	if s == nil {
		return nil
	}
	v := squeeze(*s)
	if r := []rune(v); len(r) > maxCheckValue {
		v = string(r[:maxCheckValue])
	}
	return &v
}

// FileDate is when a file was attached in JobAdder (its listing's date),
// nil when the listing gives none.
func FileDate(listed json.RawMessage) *time.Time {
	return moment(object(listed), "dateCreated", "createdAt", "dateUploaded", "uploadedAt", "dateAdded", "updatedAt", "dateUpdated")
}

// ResumeFile is one of a person's own files, as the check picks among them.
type ResumeFile struct {
	ID   string
	Meta json.RawMessage
}

// NewestResume is which of a person's own files is read: their newest
// résumé (NewestFirst); -1 when none is taken as a CV.
func NewestResume(files []ResumeFile) int {
	if newest := NewestFirst(files); len(newest) > 0 {
		return newest[0]
	}
	return -1
}

// NewestFirst are a person's own files taken as CVs, by their places in
// files, the newest first: those JobAdder calls a résumé or CV before those
// of no type, by their dates in JobAdder, those without one after, the last
// kept first.
func NewestFirst(files []ResumeFile) []int {
	type resume struct {
		place int
		typed bool
		at    *time.Time
	}
	var found []resume
	for i, f := range files {
		if kind := FileKind(f.Meta); TakenAsCV(kind) {
			found = append(found, resume{i, kind != nil, FileDate(f.Meta)})
		}
	}
	first := func(a bool) int {
		if a {
			return -1
		}
		return 1
	}
	slices.SortFunc(found, func(a, b resume) int {
		switch {
		case a.typed != b.typed:
			return first(a.typed)
		case (a.at == nil) != (b.at == nil):
			return first(a.at != nil)
		case a.at != nil && !a.at.Equal(*b.at):
			return first(a.at.After(*b.at))
		}
		return b.place - a.place
	})
	out := make([]int, len(found))
	for i, r := range found {
		out[i] = r.place
	}
	return out
}

// Accepted are the values Bring into HyPlug uses instead of JobAdder's (by
// field, the fixes accepted).
type Accepted map[string]string

// Apply puts the accepted values in place of JobAdder's: a name as a CV's
// reading names a candidate (its first word, then the rest).
func (a Accepted) Apply(in Incoming) Incoming {
	set := func(field string, to **string) {
		if v, ok := a[field]; ok && v != "" {
			*to = &v
		}
	}
	if name, ok := a[FieldName]; ok && name != "" {
		in.FirstName, in.LastName = splitName(name)
	}
	set(FieldTitle, &in.CurrentTitle)
	set(FieldEmployer, &in.CurrentCompany)
	set(FieldLocation, &in.Location)
	set(FieldEmail, &in.Email)
	if v, ok := a[FieldPhone]; ok && v != "" {
		if in.Phone == nil {
			in.Phone = &v
		} else if in.AltPhone == nil {
			in.AltPhone = &v
		}
	}
	return in
}
