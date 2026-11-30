package matching

import (
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func TestTheSalaryCapSaidIsReadHereNeverByTheAI(t *testing.T) {
	for said, want := range map[string]*api.SalaryCap{
		"finance manager, under RM 8k":                       {Amount: "8000", Currency: "MYR"},
		"budget is around 9,500 a month":                    {Amount: "9500", Currency: "MYR"},
		"max SGD 6000":                                      {Amount: "6000", Currency: "SGD"},
		"up to 120k a year":                                 {Amount: "10000", Currency: "MYR"},
		"Below RM8.5K":                                      {Amount: "8500", Currency: "MYR"},
		"notice within 2 weeks, max 5 years in audit":       nil, // counts, not money
		"SAP FICO consultant in KL":                         nil,
		"not more than 12 thousand, notice 1 month at most": {Amount: "12000", Currency: "MYR"},
	} {
		assert.Equal(t, want, SalaryCapFrom(said), said)
	}
}

func TestTheSearchWrittenKeepsToWhatTheSearchTakesAndTheCompanysLists(t *testing.T) {
	opts := CleanWritingOptions(&api.SearchWritingOptions{
		Specialization: &[]string{"Finance & Accounting", " Tax ", "Tax"},
		Skills:         &[]string{"SAP FICO", "Excel"},
		Certifications: &[]string{"ACCA", "CPA"},
		Industry:       &[]string{"Manufacturing"},
	})
	require.Equal(t, []string{"Finance & Accounting", "Tax"}, *opts.Specialization, "trimmed, each once")
	f := api.TalentWrittenFilters{
		Availability:      &[]string{"looking", "eager", "passive", "looking"},
		WorkAuthorization: &[]string{"local", "citizen"},
		Nationality:       &[]string{"my", "Malaysia", "SG"},
		Specialization:    &[]string{"finance & accounting", "Audit"},
		Skills:            &[]string{"sap fico"},
		SkillsMatch:       nullable.NewNullableWithValue("ANY"),
		Certifications:    &[]string{"acca", "cpa", "CIMA"},
		Industry:          &[]string{"Banking"},
		Location:          nullable.NewNullableWithValue("  Kuala Lumpur "),
		NoticeMaxDays:     nullable.NewNullableWithValue(30),
		UpdatedWithinDays: nullable.NewNullableWithValue(0),
	}
	cap := &api.SalaryCap{Amount: "8000", Currency: "MYR"}
	got := WrittenSearch(`  ("finance manager"   OR "head of finance") NOT audit `, f, opts, cap)
	require.NotNil(t, got.Boolean)
	assert.Equal(t, `("finance manager" OR "head of finance") NOT audit`, *got.Boolean)
	assert.Equal(t, []api.CandidateAvailability{"looking", "passive"}, *got.Availability, "only the search's values, each once")
	assert.Equal(t, []api.WorkAuthorizationKind{"local"}, *got.WorkAuthorization)
	assert.Equal(t, []string{"MY", "SG"}, *got.Nationality, "country codes only")
	assert.Equal(t, []string{"Finance & Accounting"}, *got.Specialization, "as the company's list spells it; not one off the list")
	assert.Equal(t, []string{"SAP FICO"}, *got.Skills)
	assert.Equal(t, api.CandidateSearchSkillsMatchAny, *got.SkillsMatch)
	assert.Equal(t, []string{"ACCA", "CPA"}, *got.Certifications)
	assert.Nil(t, got.Industry, "an industry off the list is left out")
	assert.Equal(t, "Kuala Lumpur", *got.Location)
	assert.Equal(t, 30, *got.NoticeMaxDays)
	assert.Nil(t, got.UpdatedWithinDays, "0 days is not a search")
	assert.Equal(t, cap, got.ExpectedSalaryMax)
	assert.True(t, searchesBy(got))
	assert.False(t, searchesBy(WrittenSearch("   ", api.TalentWrittenFilters{Industry: &[]string{"Banking"}}, opts, nil)), "nothing left to search by")
}
