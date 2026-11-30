package app_test

// Say who you want: the AI writes a candidate search from what was said.
// Amounts of money never reach it; a salary cap said is read by HyPlug and
// kept only for roles that may see salaries; the AI's filters are kept to
// the search's values and the company's own lists.

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestSayWhoYouWantAndTheAIWritesTheSearchWithoutTheMoney(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	said := "finance manager or head of finance, ACCA or CPA, manufacturing, in KL, not from audit firms, " +
		"1 month notice, budget is around RM 9,500"
	body := map[string]any{"said": said, "options": map[string]any{
		"certifications": []string{"ACCA", "CPA"}, "industry": []string{"Manufacturing"}, "specialization": []string{"Finance & Accounting"},
	}}
	write := func(role api.Role) (api.SearchWriting, claimedJob) {
		res := a.request(http.MethodPost, "/v1/talent-searches/writings", tenant.Users[role].Token, body)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var w api.SearchWriting
		res.JSON(&w)
		assert.Equal(t, api.SearchWritingStatusWriting, w.Status)
		return w, claimAIJobWhere(t, aiConn, "writingId", w.Id)
	}
	answer := api.TalentSearchWrittenJob{
		Boolean: nullable.NewNullableWithValue(`("finance manager" OR "head of finance") AND (ACCA OR CPA) NOT (audit OR "big 4")`),
		Filters: api.TalentWrittenFilters{
			Certifications: &[]string{"acca", "cpa", "CIMA"}, Industry: &[]string{"manufacturing"},
			Availability: &[]string{"looking", "keen"}, Location: nullable.NewNullableWithValue("Kuala Lumpur"),
			NoticeMaxDays: nullable.NewNullableWithValue(30),
		},
		Error: nullable.NewNullNullable[string](), Model: nullable.NewNullableWithValue("stand-in"), InputTokens: 120, OutputTokens: 60,
	}

	w, job := write(api.RoleRecruiter)
	var asked api.TalentWriteSearchJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Contains(t, asked.Said, "finance manager or head of finance")
	assert.Contains(t, asked.Said, "1 month notice", "counts stay")
	assert.NotContains(t, asked.Said, "9,500", "no amount of money reaches the AI")
	assert.Equal(t, []string{"ACCA", "CPA"}, *asked.Options.Certifications)

	answer.WritingId = w.Id
	answerAIJob(t, a, aiConn, job, api.JobKindTalentSearchWritten, answer)
	res := a.request(http.MethodGet, "/v1/talent-searches/writings/"+w.Id, tenant.Users[api.RoleRecruiter].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&w)
	require.Equal(t, api.SearchWritingStatusDone, w.Status)
	search := w.Search.MustGet()
	assert.Equal(t, `("finance manager" OR "head of finance") AND (ACCA OR CPA) NOT (audit OR "big 4")`, *search.Boolean)
	assert.Equal(t, []string{"ACCA", "CPA"}, *search.Certifications, "kept to the company's list, as it spells them")
	assert.Equal(t, []string{"Manufacturing"}, *search.Industry)
	assert.Equal(t, []api.CandidateAvailability{"looking"}, *search.Availability)
	assert.Equal(t, "Kuala Lumpur", *search.Location)
	assert.Equal(t, 30, *search.NoticeMaxDays)
	require.NotNil(t, search.ExpectedSalaryMax, "a recruiter may see salaries: the cap said is kept")
	assert.Equal(t, api.SalaryCap{Amount: "9500", Currency: "MYR"}, *search.ExpectedSalaryMax)

	other := a.request(http.MethodGet, "/v1/talent-searches/writings/"+w.Id, tenant.Users[api.RoleSourcer].Token, nil)
	assert.Equal(t, http.StatusNotFound, other.Status, "a written search is its writer's own")

	w, job = write(api.RoleSourcer)
	answer.WritingId = w.Id
	answerAIJob(t, a, aiConn, job, api.JobKindTalentSearchWritten, answer)
	a.request(http.MethodGet, "/v1/talent-searches/writings/"+w.Id, tenant.Users[api.RoleSourcer].Token, nil).JSON(&w)
	require.Equal(t, api.SearchWritingStatusDone, w.Status)
	assert.Nil(t, w.Search.MustGet().ExpectedSalaryMax, "a role that may not see salaries gets no salary cap")

	short := a.request(http.MethodPost, "/v1/talent-searches/writings", tenant.Users[api.RoleRecruiter].Token, map[string]any{"said": " a "})
	assert.Equal(t, http.StatusBadRequest, short.Status)
}

func TestAWrittenSearchWithNothingToSearchBySaysSo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPost, "/v1/talent-searches/writings", token, map[string]any{"said": "someone good"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var w api.SearchWriting
	res.JSON(&w)
	job := claimAIJobWhere(t, aiConn, "writingId", w.Id)
	answerAIJob(t, a, aiConn, job, api.JobKindTalentSearchWritten, api.TalentSearchWrittenJob{
		WritingId: w.Id, Boolean: nullable.NewNullNullable[string](), Filters: api.TalentWrittenFilters{Industry: &[]string{"Banking"}},
		Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	a.request(http.MethodGet, "/v1/talent-searches/writings/"+w.Id, token, nil).JSON(&w)
	assert.Equal(t, api.SearchWritingStatusFailed, w.Status)
	assert.Contains(t, w.Error.MustGet(), "nothing to search by")
}

// A writing whose AI job was given up says so: it is not "writing" for a day.
func TestAWrittenSearchWhoseAIJobDiedSaysSo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPost, "/v1/talent-searches/writings", token, map[string]any{"said": "finance manager in KL"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var w api.SearchWriting
	res.JSON(&w)
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "writingId", w.Id), true, "RuntimeError: the worker fell over")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	a.request(http.MethodGet, "/v1/talent-searches/writings/"+w.Id, token, nil).JSON(&w)
	assert.Equal(t, api.SearchWritingStatusFailed, w.Status)
	assert.Contains(t, w.Error.MustGet(), "could not write the search")
}

// Amounts said bare, in words or after "salary" never reach the AI; the rest
// of what was asked does.
func TestNoAmountSaidAnyWayReachesTheAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for said, want := range map[string]struct{ gone, kept []string }{
		"finance manager, salary up to 12 thousand, ACCA, in KL":    {[]string{"12"}, []string{"finance manager", "ACCA, in KL"}},
		"budget 9500, head of finance, manufacturing":               {[]string{"9500"}, []string{"head of finance, manufacturing"}},
		"accountant, gaji lapan ribu, 5 years in audit, Penang":     {[]string{"lapan ribu"}, []string{"5 years in audit, Penang"}},
		"finance manager, budget around nine thousand five hundred": {[]string{"nine thousand", "five hundred"}, []string{"finance manager"}},
	} {
		res := a.request(http.MethodPost, "/v1/talent-searches/writings", token, map[string]any{"said": said})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var w api.SearchWriting
		res.JSON(&w)
		var asked api.TalentWriteSearchJob
		require.NoError(t, json.Unmarshal(claimAIJobWhere(t, aiConn, "writingId", w.Id).Payload, &asked))
		for _, g := range want.gone {
			assert.NotContains(t, asked.Said, g, said)
		}
		for _, k := range want.kept {
			assert.Contains(t, asked.Said, k, "the rest of what was asked reaches it: %s", said)
		}
	}
	res := a.request(http.MethodPost, "/v1/talent-searches/writings", token, map[string]any{"said": "accountant, salary under RM 8k, ACCA, in KL, 5 years"})
	require.Equal(t, http.StatusAccepted, res.Status)
	var w api.SearchWriting
	res.JSON(&w)
	var asked api.TalentWriteSearchJob
	require.NoError(t, json.Unmarshal(claimAIJobWhere(t, aiConn, "writingId", w.Id).Payload, &asked))
	assert.Equal(t, "accountant, salary [amount removed], ACCA, in KL, 5 years", asked.Said, "after the word salary, the request goes on")
}
