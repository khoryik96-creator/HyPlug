package documents

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// A training example carries the CV's text without salary figures and,
// of the candidate's values now, only those the scorer learns: never a
// salary, a title or anything else they hold. Made-up values only.
func TestALearningExampleCarriesOnlyTheFieldsTheScorerLearns(t *testing.T) {
	cv := LearningCV{DocumentID: "doc_1", CandidateID: "can_1", FileName: "cv.pdf",
		Text: "SITI AISYAH\nsiti@example.com\nExpected salary: RM 7,654\nKuala Lumpur\n", Corrected: []string{"email", "currentTitle", "phone"}}
	holds := map[string]string{"name": "Siti Aisyah", "email": "siti@example.com", "location": "Kuala Lumpur",
		"nationality": "Malaysian", "residenceCountry": "MY", "currentTitle": "Finance Manager",
		HoldsWorkAuthorization: "expat_eligible/rp_t"}
	ex, corrections, ok := LearningExample(cv, holds, 7)
	require.True(t, ok)
	assert.Equal(t, 7, ex.Group)
	assert.NotContains(t, ex.Text, "7,654")
	assert.Contains(t, ex.Text, "[salary removed]")
	assert.Equal(t, 1, corrections, "the email; the title is not learned and no phone is held")
	assert.Equal(t, "Siti Aisyah", *ex.Right.FullName)
	assert.Nil(t, ex.Right.Phone)
	assert.Nil(t, ex.Right.Nationality, "not a country code")
	assert.Equal(t, "MY", *ex.Right.ResidenceCountry)
	assert.Equal(t, api.CvReaderRightWorkPass("rp_t"), *ex.Right.WorkPass)
	assert.Equal(t, "cv.pdf", *ex.FileName)

	_, _, ok = LearningExample(LearningCV{Text: "x"}, map[string]string{"currentTitle": "Manager"}, 0)
	assert.False(t, ok, "nothing the scorer learns")
	long, _, _ := LearningExample(LearningCV{Text: strings.Repeat("a", learnTextLimit+10)}, map[string]string{"email": "a@example.com"}, 0)
	assert.Len(t, long.Text, learnTextLimit)
}

// The pass a work authorization rests on: "none" for a local or one who
// needs a visa, the basis for an expat eligible to work, "" when not set.
func TestTheWorkPassOfAWorkAuthorization(t *testing.T) {
	assert.Equal(t, "none", WorkPassOf("local"))
	assert.Equal(t, "none", WorkPassOf("requires_visa"))
	assert.Equal(t, "spouse_visa", WorkPassOf("expat_eligible/spouse_visa"))
	assert.Empty(t, WorkPassOf("expat_eligible"), "no basis set")
	assert.Empty(t, WorkPassOf("expat_eligible/employment_pass"), "not a pass the reader reads")
	assert.Empty(t, WorkPassOf(""))
}

// The learned weights are used only when the fields in use read more of
// the held-out CVs right than the fixed rules did.
func TestLearnedWeightsMustBeatTheFixedRules(t *testing.T) {
	fit := func(learned, fixed int, use bool) *api.CvReaderFieldFit {
		return &api.CvReaderFieldFit{LearnedRight: learned, FixedRight: fixed, Use: use}
	}
	assert.True(t, BeatsFixed(api.CvReaderFitByField{Phone: fit(9, 7, true), Email: fit(5, 6, false)}))
	assert.False(t, BeatsFixed(api.CvReaderFitByField{Phone: fit(7, 7, true)}), "as good is not better")
	assert.False(t, BeatsFixed(api.CvReaderFitByField{Phone: fit(9, 7, false)}), "none in use")
	assert.False(t, BeatsFixed(api.CvReaderFitByField{}))
}

// A run learns from 5000 CVs at most, each company's newest in an equal
// share (2000 of one company at most).
func TestATrainingRunLearnsFromAnEqualShareOfEachCompany(t *testing.T) {
	assert.Equal(t, 2000, LearnPerCompany(1))
	assert.Equal(t, 2000, LearnPerCompany(2))
	assert.Equal(t, 500, LearnPerCompany(10))
	assert.Equal(t, 5, LearnPerCompany(1000))
	assert.Equal(t, 2000, LearnPerCompany(0))
}

// hp cv-accuracy counts each company's CVs in its own transaction and adds
// up only the counts: per detail in the printed order, per reader as first met.
func TestAccuracyCountsAddUpAcrossCompanies(t *testing.T) {
	var all AccuracyReport
	all.Add(AccuracyReport{CVs: 2,
		Fields:  []AccuracyField{{Field: "phone", Checked: 2, Right: 1, TwoWays: 2, OtherChosen: 1}},
		Readers: []AccuracyReader{{Reader: "rules@16", Checked: 2, Right: 1}}})
	all.Add(AccuracyReport{CVs: 3,
		Fields:  []AccuracyField{{Field: "name", Checked: 3, Right: 3}, {Field: "phone", Checked: 3, Right: 2}, {Field: "workPass", Checked: 1}},
		Readers: []AccuracyReader{{Reader: "rules@16+learned@2", Checked: 4, Right: 4}, {Reader: "rules@16", Checked: 3, Right: 1}}})
	all.Add(AccuracyReport{})
	assert.Equal(t, AccuracyReport{CVs: 5,
		Fields: []AccuracyField{{Field: "name", Checked: 3, Right: 3}, {Field: "phone", Checked: 5, Right: 3, TwoWays: 2, OtherChosen: 1},
			{Field: "workPass", Checked: 1}},
		Readers: []AccuracyReader{{Reader: "rules@16", Checked: 5, Right: 2}, {Reader: "rules@16+learned@2", Checked: 4, Right: 4}},
	}, all)
}
