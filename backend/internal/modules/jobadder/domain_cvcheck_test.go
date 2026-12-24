package jobadder

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func s(v string) *string { return &v }

func at(v string) *time.Time {
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		panic(err)
	}
	return &t
}

// Made-up people only.
func TestEachFieldOfAResumeIsSortedAgainstJobAdders(t *testing.T) {
	person := Person{FirstName: "TAN MEI", LastName: "LING", Title: s("Accounts Executive"), Employer: s("Old Co Sdn Bhd"),
		Place: nil, Email: s("tan.meiling@example.test"), Mobile: nil, Phone: nil, LastActive: at("2022-03-01T00:00:00Z")}
	cv := CVValues{FullName: s("Tan Mei Ling"), Title: s("Finance Manager"), Employer: s("Contoh Foods Sdn Bhd"),
		Location: s("Petaling Jaya, Selangor"), Email: s("meiling.tan@example.test"), Phone: s("+60 12-345 6789"), LatestStart: "2023-01"}

	checks := SortFields(person, cv, at("2023-06-01T00:00:00Z"))
	assert.Equal(t, []Check{
		{Field: FieldName, Kind: KindFix, Reason: ReasonStyle, JobAdder: s("TAN MEI LING"), CV: "Tan Mei Ling"},
		{Field: FieldTitle, Kind: KindFix, Reason: ReasonNewer, JobAdder: s("Accounts Executive"), CV: "Finance Manager"},
		{Field: FieldEmployer, Kind: KindFix, Reason: ReasonNewer, JobAdder: s("Old Co Sdn Bhd"), CV: "Contoh Foods Sdn Bhd"},
		{Field: FieldLocation, Kind: KindFix, Reason: ReasonEmpty, CV: "Petaling Jaya, Selangor"},
		// the email is never replaced, only filled; the phone is filled
		{Field: FieldPhone, Kind: KindFix, Reason: ReasonEmpty, CV: "+60 12-345 6789"},
	}, checks)

	// An older CV only fills what JobAdder has not.
	older := SortFields(person, cv, at("2020-01-01T00:00:00Z"))
	assert.Equal(t, []string{FieldName, FieldLocation, FieldPhone}, fieldsOf(older))

	// The same title, in other capitals: nothing to fix.
	same := cv
	same.Title, same.Employer = s("accounts executive"), s("OLD CO SDN BHD")
	assert.Equal(t, []string{FieldName, FieldLocation, FieldPhone}, fieldsOf(SortFields(person, same, at("2023-06-01T00:00:00Z"))))
}

func TestWhenTheNamesDoNotMatchOnlyTheNameIsFlagged(t *testing.T) {
	person := Person{FirstName: "Daniel", LastName: "Lim", LastActive: at("2020-01-01T00:00:00Z")}
	cv := CVValues{FullName: s("Aina Rahman"), Title: s("Finance Manager"), Location: s("Shah Alam"), Phone: s("+60 12-345 6701")}
	assert.Equal(t, []Check{{Field: FieldName, Kind: KindConflict, Reason: ReasonMismatch, JobAdder: s("Daniel Lim"), CV: "Aina Rahman"}},
		SortFields(person, cv, at("2024-01-01T00:00:00Z")), "the résumé is likely someone else's: nothing else of it is used")
}

func TestNothingIsSortedFromAResumeThatSaysNothingNew(t *testing.T) {
	person := Person{FirstName: "Aina", LastName: "Rahman", Title: s("Finance Manager"), Email: s("aina@example.test")}
	assert.Empty(t, SortFields(person, CVValues{FullName: s("Aina Rahman"), Title: s("Finance Manager")}, nil))
	assert.Empty(t, SortFields(person, CVValues{}, nil))
}

func TestAResumeIsNewerOnOrAfterTheDayBeforeJobAddersLastChange(t *testing.T) {
	changed := at("2023-05-10T09:00:00Z")
	assert.True(t, CVNewer(at("2023-05-10T08:59:00Z"), "", changed), "attaching it changed the record a moment later")
	assert.True(t, CVNewer(at("2024-01-01T00:00:00Z"), "", changed))
	assert.False(t, CVNewer(at("2023-05-01T00:00:00Z"), "2024-02", changed), "its own date decides when it has one")
	assert.True(t, CVNewer(nil, "2023-06", changed), "no date: its latest job started after the change")
	assert.True(t, CVNewer(nil, "2024", changed))
	assert.False(t, CVNewer(nil, "2023-05", changed))
	assert.False(t, CVNewer(nil, "2023", changed))
	assert.False(t, CVNewer(nil, "", changed))
	assert.True(t, CVNewer(nil, "", nil), "JobAdder gave no date")
}

func TestTheNewestResumeIsRead(t *testing.T) {
	meta := func(v string) json.RawMessage { return json.RawMessage(v) }
	files := []ResumeFile{
		{ID: "letter", Meta: meta(`{"type":"CoverLetter","dateCreated":"2024-01-01T00:00:00Z"}`)},
		{ID: "untyped", Meta: meta(`{"dateCreated":"2024-02-01T00:00:00Z"}`)},
		{ID: "old", Meta: meta(`{"type":"Resume","dateCreated":"2019-01-01T00:00:00Z"}`)},
		{ID: "new", Meta: meta(`{"type":"FormattedResume","dateCreated":"2023-01-01T00:00:00Z"}`)},
		{ID: "undated", Meta: meta(`{"type":"Resume"}`)},
	}
	assert.Equal(t, 3, NewestResume(files), "a résumé JobAdder calls one, the newest by its date")
	assert.Equal(t, 1, NewestResume(files[:2]), "else a file of no type")
	assert.Equal(t, -1, NewestResume(files[:1]), "a cover letter is not read")
	assert.Equal(t, 1, NewestResume([]ResumeFile{{ID: "a", Meta: meta(`{"type":"Resume"}`)}, {ID: "b", Meta: nil}, {ID: "c", Meta: meta(`{"type":"CV"}`)}}[1:]),
		"none dated: the last kept")

	assert.Equal(t, []int{3, 2, 4, 1}, NewestFirst(files), "JobAdder's résumés by their dates, one without a date after them, then those of no type; no cover letter")
	assert.Equal(t, []int{1, 0}, NewestFirst([]ResumeFile{{ID: "a", Meta: meta(`{"type":"Resume","dateCreated":"2020-01-01T00:00:00Z"}`)},
		{ID: "b", Meta: meta(`{"type":"Resume","dateCreated":"2020-01-01T00:00:00Z"}`)}}), "added at once: the last kept first")
}

func TestAcceptedFixesAreWhatBringIntoHyPlugUses(t *testing.T) {
	in := Incoming{FirstName: "Resume", LastName: "Final", Email: s("x@example.test"), CurrentTitle: s("Clerk")}
	out := Accepted{FieldName: "Siti Nurhaliza binti Ahmad", FieldTitle: "Finance Manager", FieldPhone: "+60 12-345 6789"}.Apply(in)
	assert.Equal(t, "Siti", out.FirstName)
	assert.Equal(t, "Nurhaliza binti Ahmad", out.LastName)
	assert.Equal(t, "Finance Manager", *out.CurrentTitle)
	assert.Equal(t, "+60 12-345 6789", *out.Phone)
	assert.Equal(t, "x@example.test", *out.Email, "a field not fixed stays JobAdder's")
	assert.Equal(t, in, Accepted{}.Apply(in))

	for name, want := range map[string][2]string{
		"Dato' Ahmad Faiz bin Ali": {"Dato' Ahmad", "Faiz bin Ali"}, // never a first name that is only a title
		"Dr. Kavitha a/p Ramasamy": {"Dr. Kavitha", "a/p Ramasamy"},
		"Tan Sri Lim Kok Seng":     {"Tan", "Sri Lim Kok Seng"}, // Tan is a surname too: not taken for a title
		"Nurul Huda":               {"Nurul", "Huda"},
		"Kumar":                    {"Kumar", ""},
	} {
		out := Accepted{FieldName: name}.Apply(in)
		assert.Equal(t, want, [2]string{out.FirstName, out.LastName}, name)
	}
}

func fieldsOf(checks []Check) []string {
	out := make([]string, len(checks))
	for i, c := range checks {
		out[i] = c.Field
	}
	return out
}
