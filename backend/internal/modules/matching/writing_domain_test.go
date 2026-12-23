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
		"finance manager, under RM 8k":                      {Amount: "8000", Currency: "MYR"},
		"budget is around 9,500 a month":                    {Amount: "9500", Currency: "MYR"},
		"max SGD 6000":                                      {Amount: "6000", Currency: "SGD"},
		"up to 120k a year":                                 {Amount: "10000", Currency: "MYR"},
		"Below RM8.5K":                                      {Amount: "8500", Currency: "MYR"},
		"notice within 2 weeks, max 5 years in audit":       nil, // counts, not money
		"SAP FICO consultant in KL":                         nil,
		"not more than 12 thousand, notice 1 month at most": {Amount: "12000", Currency: "MYR"},
		// A count said first does not hide the cap said after it.
		"within 1 month notice, budget RM 9k":   {Amount: "9000", Currency: "MYR"},
		"max 5 years in audit, under RM 8k":     {Amount: "8000", Currency: "MYR"},
		"up to 2 weeks notice, budget up to 9k": {Amount: "9000", Currency: "MYR"},
		// A range's end is the cap; a currency said after the amount counts.
		"budget 8-9k":      {Amount: "9000", Currency: "MYR"},
		"budget 8 to 9k":   {Amount: "9000", Currency: "MYR"},
		"max 6000 SGD":     {Amount: "6000", Currency: "SGD"},
		"budget 8k SGD":    {Amount: "8000", Currency: "SGD"},
		"under 7k ringgit": {Amount: "7000", Currency: "MYR"},
		// Any currency, before or after the amount, by its code or its name.
		"under 8000 CHF":               {Amount: "8000", Currency: "CHF"},
		"max CHF 8,000":                {Amount: "8000", Currency: "CHF"},
		"budget up to 9k swiss francs": {Amount: "9000", Currency: "CHF"},
		"under 20,000 dirhams a month": {Amount: "20000", Currency: "AED"},
		"max 6000 singapore dollars":   {Amount: "6000", Currency: "SGD"},
		"budget NT$ 80,000":            {Amount: "80000", Currency: "TWD"},
		// A count after a capping word is not money, unless money is talked about.
		"max 1500 headcount":         nil,
		"managed up to 2000 staff":   nil,
		"expected salary under 8000": {Amount: "8000", Currency: "MYR"},
		"under 8000 a month":         {Amount: "8000", Currency: "MYR"},
	} {
		assert.Equal(t, want, SalaryCapFrom(said), said)
	}
}

func TestNoAmountOfMoneyReachesTheAIButCountsAndWhatWasAskedDo(t *testing.T) {
	for said, gone := range map[string][]string{
		"budget 9500, finance manager":                     {"9500"},
		"finance manager, not more than 12 thousand":       {"12 thousand", "12"},
		"under 8000 a month, ACCA":                         {"8000"},
		"no more than 9000, in KL":                         {"9000"},
		"budget around nine thousand five hundred ringgit": {"nine thousand", "five hundred"},
		"budget 8-9k, SAP FICO":                            {"8-", "9k"},
		"head of finance, gaji lapan ribu":                 {"lapan ribu"},
		"finance manager, RM 8,765 max":                    {"8,765"},
		"finance manager, budget OMR 850 a month":          {"850"},
	} {
		got := ForTheAI(said)
		for _, g := range gone {
			assert.NotContains(t, got, g, said)
		}
	}
	// Saying "salary" keeps the rest of the request (one line): only the cap said goes.
	assert.Equal(t, "salary [amount removed], finance manager or head of finance, ACCA, manufacturing",
		ForTheAI("salary up to RM 9k, finance manager or head of finance, ACCA, manufacturing"))
	assert.Equal(t, "finance manager, expected salary [amount removed], in KL, manufacturing",
		ForTheAI("finance manager, expected salary max RM 9k, in KL, manufacturing"))
	kept := "within 1 month notice, 5 years in audit, since 2019, two months, max 1500 headcount"
	assert.Equal(t, "within 1 month notice, 5 years in audit, since 2019, two months, max [amount removed] headcount", ForTheAI(kept),
		"counts and years stay; a large number may be money, so it goes")
}

func TestABooleanTheSearchCannotReadIsLeftOut(t *testing.T) {
	opts := CleanWritingOptions(nil)
	assert.Nil(t, WrittenSearch(`("finance manager" OR`, api.TalentWrittenFilters{}, opts, nil).Boolean, "unbalanced: searching would fail")
	assert.Nil(t, WrittenSearch(`"head of finance`, api.TalentWrittenFilters{}, opts, nil).Boolean, "a stray quote")
	assert.NotNil(t, WrittenSearch(`"head of finance" AND ACCA`, api.TalentWrittenFilters{}, opts, nil).Boolean)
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
		Nationality:       &[]string{"my", "Malaysia", "SG", "UK", "Saudi Arabia", "XX", "Asian"},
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
	assert.Equal(t, []string{"MY", "SG", "GB", "SA"}, *got.Nationality, "countries' codes only, a name turned into its code")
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
