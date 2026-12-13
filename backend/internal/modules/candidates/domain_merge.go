package candidates

import (
	"reflect"
	"time"
)

// UndoMergeFor is how long a merge can be undone (1.192.0): until then the
// duplicate is hidden, not deleted; then the upkeep deletes it for good.
const UndoMergeFor = 30 * 24 * time.Hour

// profileField points at one of a profile's fields, by the name FillFrom
// gives it.
func profileField(p *Profile, name string) any {
	switch name {
	case "email":
		return &p.Email
	case "altEmail":
		return &p.AltEmail
	case "phone":
		return &p.Phone
	case "altPhone":
		return &p.AltPhone
	case "nationality":
		return &p.Nationality
	case "residenceCountry":
		return &p.ResidenceCountry
	case "linkedinUrl":
		return &p.LinkedinURL
	case "availability":
		return &p.Availability
	case "industry":
		return &p.Industry
	case "specialization":
		return &p.Specialization
	case "currentTitle":
		return &p.CurrentTitle
	case "currentCompany":
		return &p.CurrentCompany
	case "location":
		return &p.Location
	case "source":
		return &p.Source
	case "workAuthorization":
		return &p.WorkAuthorization
	case "noticePeriod":
		return &p.NoticePeriod
	case "tags":
		return &p.Tags
	case "skills":
		return &p.Skills
	case "certifications":
		return &p.Certifications
	}
	return nil
}

// fieldWords names a field filled at a merge in a sentence ("their phone").
var fieldWords = map[string]string{
	"email": "email", "altEmail": "alternate email", "phone": "phone", "altPhone": "alternate phone",
	"nationality": "nationality", "residenceCountry": "country of residence", "linkedinUrl": "LinkedIn link",
	"availability": "status", "industry": "industry", "specialization": "specialization", "currentTitle": "current title",
	"currentCompany": "current company", "location": "location", "source": "source", "workAuthorization": "work authorization",
	"noticePeriod": "notice period", "tags": "tags", "skills": "skills", "certifications": "certifications",
}

// FieldWords is a field's name in a sentence ("alternate phone").
func FieldWords(name string) string {
	if w, ok := fieldWords[name]; ok {
		return w
	}
	return name
}

// FieldChanged says a field filled at a merge was changed since ("Farid
// Hassan's tags were changed"), why an undo is refused.
func FieldChanged(name, field string) string {
	verb := "was"
	switch field {
	case "tags", "skills", "certifications":
		verb = "were"
	}
	return name + "'s " + FieldWords(field) + " " + verb + " changed"
}

// UnfillFrom undoes FillFrom: each field the merge filled (filled) goes back
// to what the candidate kept had before (before), as long as it still holds
// what the merge gave it (after). It returns the profile with those fields
// put back, or the name of the first one changed since (then nothing can be
// told apart, and the undo is refused).
func UnfillFrom(current, before, after Profile, filled []string) (Profile, string) {
	out := current
	for _, name := range filled {
		now, was, gave := profileField(&out, name), profileField(&before, name), profileField(&after, name)
		if now == nil {
			continue // a field no longer filled by merges: nothing to put back
		}
		if !sameField(reflect.ValueOf(now).Elem(), reflect.ValueOf(gave).Elem()) {
			return current, name
		}
		reflect.ValueOf(now).Elem().Set(reflect.ValueOf(was).Elem())
	}
	return out, ""
}

// sameField: two values of one field are equal (an empty list is no list).
func sameField(a, b reflect.Value) bool {
	if a.Kind() == reflect.Slice && a.Len() == 0 && b.Len() == 0 {
		return true
	}
	return reflect.DeepEqual(a.Interface(), b.Interface())
}
