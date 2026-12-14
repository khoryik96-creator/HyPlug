package documents

import (
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func src(value, quote string) nullable.Nullable[api.SourcedText] {
	return nullable.NewNullableWithValue(api.SourcedText{Value: value, Quote: quote})
}

func twoWays(field api.TwoWayField, value string) *[]api.TwoWayReading {
	return &[]api.TwoWayReading{{Field: field, Other: api.SourcedText{Value: value, Quote: value}}}
}

// Every name and number here is invented.
const twoEmailsCV = "SITI AISYAH\nsiti@example.com | +60 12-345 6789\nPersonal: siti.aisyah@example.com\n"

// A field the rules and the AI read differently: kept as the rules read it,
// with the AI's reading beside it, when both are in the CV.
func TestAFieldReadTwoWaysKeepsBothReadingsWhenBothQuoteTheCV(t *testing.T) {
	got := groundProfile(twoEmailsCV, "", api.ParsedProfile{
		Email: src("siti@example.com", "siti@example.com"), ReadTwoWays: twoWays(api.TwoWayFieldEmail, "siti.aisyah@example.com"),
	})
	assert.Equal(t, "siti@example.com", got.Email.MustGet().Value, "the rules' reading stays the value")
	require.NotNil(t, got.ReadTwoWays)
	require.Len(t, *got.ReadTwoWays, 1)
	assert.Equal(t, "siti.aisyah@example.com", (*got.ReadTwoWays)[0].Other.Value)
	assert.Zero(t, got.Dropped)
}

func TestTheReadingThatQuotesTheCVIsKeptAlone(t *testing.T) {
	invented := groundProfile(twoEmailsCV, "", api.ParsedProfile{
		Email: src("siti@example.com", "siti@example.com"), ReadTwoWays: twoWays(api.TwoWayFieldEmail, "made.up@example.com"),
	})
	assert.Equal(t, "siti@example.com", invented.Email.MustGet().Value)
	assert.Nil(t, invented.ReadTwoWays, "the AI's reading is not in the CV: no second reading")
	assert.Equal(t, 1, invented.Dropped, "counted as left out")

	rulesWrong := groundProfile(twoEmailsCV, "", api.ParsedProfile{
		Phone: src("+60 19-000 0000", "+60 19-000 0000"), ReadTwoWays: twoWays(api.TwoWayFieldPhone, "+60 12-345 6789"),
	})
	assert.Equal(t, "+60 12-345 6789", rulesWrong.Phone.MustGet().Value, "the rules' reading is not in the CV: the AI's is the value")
	assert.Nil(t, rulesWrong.ReadTwoWays)
}

func TestOneReadingWrittenTwoWaysIsNotReadTwoWays(t *testing.T) {
	got := groundProfile(twoEmailsCV, "", api.ParsedProfile{
		FullName: src("Siti Aisyah", "SITI AISYAH"), ReadTwoWays: twoWays(api.TwoWayFieldFullName, "SITI AISYAH"),
	})
	assert.Nil(t, got.ReadTwoWays)
}

func TestSameReading(t *testing.T) {
	for _, c := range []struct {
		field, a, b string
		same        bool
	}{
		{"phone", "+60 12-345 6789", "012-345 6789", true},
		{"phone", "+60123456789", "+60 12 345 6789", true},
		{"phone", "+60 12-345 6789", "+60 12-345 6780", false},
		{"phone", "6789", "56789", false},
		{"name", "Koh, Siew Yee", "SIEW YEE KOH", true},
		{"name", "Siew Yee", "Siew Yee Koh", false},
		{"email", "Siti@Example.com", "siti@example.com ", true},
		{"currentTitle", "Finance  Manager", "finance manager", true},
		{"location", "", "", true},
		{"location", "Ipoh", "", false},
		// Corrected before the reader added countries: the same place.
		{"location", "Shah Alam, Selangor", "Shah Alam, Selangor, Malaysia", true},
		{"location", "tampines, singapore", "Tampines", true},
		{"location", "Shah Alam, Selangor", "Shah Alam, Selangor, Kajang", false},
		{"location", "Shah Alam", "Shah Alam, Selangor, Malaysia", false},
		{"location", "Shah Alam, Sel", "Shah Alam, Selangor", false},
	} {
		assert.Equal(t, c.same, SameReading(c.field, c.a, c.b), "%s: %q vs %q", c.field, c.a, c.b)
	}
}

func TestCountRecheck(t *testing.T) {
	cv := func(name, phone, title string) api.ParsedProfile {
		return api.ParsedProfile{FullName: src(name, name), Phone: src(phone, phone),
			Experience: []api.ParsedJob{{Title: src(title, title), Current: true}}}
	}
	fixed := map[string]string{"name": "Farid Hassan", "phone": "+60123456789", "currentTitle": "Finance Manager"}
	report := CountRecheck([]RecheckItem{
		{ // the name and the title corrected: the new rules read the name right, not the title
			DocumentID: "doc_a", Read: true, Reader: "rules@17",
			Before:      cv("Curriculum Vitae", "012-345 6789", "Accounts"),
			Now:         cv("Farid Hassan", "012-345 6789", "Accounts"),
			Corrections: []Correction{{"name", correctedOnProfile}, {"currentTitle", untickedInReview}, {"name", otherReadingUsed}},
			Candidate:   fixed,
		},
		{ // flagged as read wrong, and the phone corrected: read the same as before
			DocumentID: "doc_b", Read: true, Reader: "rules@17",
			Before:      cv("Farid Hassan", "019-000 0000", "Finance Manager"),
			Now:         cv("Farid Hassan", "019-000 0000", "Finance Manager"),
			Corrections: []Correction{{"", readWrongFlag}, {"phone", correctedOnProfile}},
			Candidate:   fixed,
		},
		{DocumentID: "doc_c", Corrections: []Correction{{"name", correctedOnProfile}}}, // the rules could not read it
	})
	assert.Equal(t, 3, report.CVs)
	assert.Equal(t, 2, report.Read)
	assert.Equal(t, []string{"rules@17"}, report.Readers)
	assert.Equal(t, []RecheckField{
		{Field: "name", Corrected: 1, NowMatch: 1, Changed: 1},
		{Field: "phone", Corrected: 1, NowMatch: 0, Changed: 0},
		{Field: "currentTitle", Corrected: 1, NowMatch: 0, Changed: 0},
	}, report.Fields, "one count per CV and field, in Review details' order")
	assert.Equal(t, 1, report.ReadWrong)
	assert.Zero(t, report.WrongNowNew, "read the same as before")
	assert.Equal(t, map[string][]string{"phone": {"doc_b"}, "currentTitle": {"doc_a"}}, report.StillOff)
}

// The learned scorer's confidence stays only with the value it was given
// for: when the reader's phone is not in the CV and the AI's takes its
// place, the AI's comes without it. Every number here is invented.
func TestTheLearnedConfidenceGoesWithTheReadersValueOnly(t *testing.T) {
	sure := float32(0.99)
	read := api.ParsedProfile{
		Email: src("siti@example.com", "siti@example.com"), Phone: src("+60 19-000 0000", "+60 19-000 0000"),
		ReadTwoWays: twoWays(api.TwoWayFieldPhone, "+60 12-345 6789"),
		Confidence:  &api.CvReadingConfidence{Email: &sure, Phone: &sure},
	}
	got := groundProfile(twoEmailsCV, "", read)
	assert.Equal(t, "+60 12-345 6789", got.Phone.MustGet().Value, "the AI's reading is the value")
	require.NotNil(t, got.Confidence)
	assert.Nil(t, got.Confidence.Phone, "the scorer was sure of another number")
	assert.Equal(t, &sure, got.Confidence.Email, "the email kept as read")
}

// With no employer picked, the job the candidate has now is the one marked
// current, else the latest by its dates (an oldest-first CV), else the first.
func TestTheLatestJobIsCurrentThenLatestByDatesThenFirst(t *testing.T) {
	job := func(title, start, end string, current bool) api.ParsedJob {
		j := api.ParsedJob{Title: src(title, title), Current: current, StartDate: nullable.NewNullableWithValue(start)}
		if end != "" {
			j.EndDate = nullable.NewNullableWithValue(end)
		}
		return j
	}
	oldestFirst := api.ParsedProfile{Experience: []api.ParsedJob{job("Clerk", "2012", "2015", false), job("Bookkeeper", "2021", "2025-06", false)}}
	assert.Equal(t, "Bookkeeper", latestJob(oldestFirst).Title.MustGet().Value)
	current := api.ParsedProfile{Experience: []api.ParsedJob{job("Clerk", "2012", "2015", false), job("Manager", "2019", "", true), job("Bookkeeper", "2016", "2018", false)}}
	assert.Equal(t, "Manager", latestJob(current).Title.MustGet().Value)
	picked := 0
	current.SelectedEmployerIndex = &picked
	assert.Equal(t, "Clerk", latestJob(current).Title.MustGet().Value, "the employer the server picked")
	assert.Nil(t, latestJob(api.ParsedProfile{}))
}
