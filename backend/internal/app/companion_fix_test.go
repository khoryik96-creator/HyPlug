package app_test

// LinkedIn early warning (1.207.0): a failed read's private page sample, kept
// only when it holds nothing personal, copied by owners and admins; the AI's
// suggested fix, checked, applied over the agency's page locations and undone.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// sampleNodes is a people search after LinkedIn's change, as pagesample.js
// sends it: ten cards drawn as divs, made-up names as shapes.
func sampleNodes() []map[string]any {
	nodes := []map[string]any{
		{"tag": "main", "depth": 0, "attrs": map[string]string{"class": "b9rkva b9rjxw"}},
		{"tag": "div", "depth": 1, "attrs": map[string]string{"componentkey": "SearchResults_SearchResultsFilterBar", "role": "toolbar"}},
		{"tag": "button", "depth": 2, "attrs": map[string]string{"aria-label": "Current companies filter"}, "text": "{{company}}"},
		{"tag": "div", "depth": 1, "attrs": map[string]string{"role": "list"}},
	}
	for i := range 10 {
		nodes = append(nodes,
			map[string]any{"tag": "div", "depth": 2, "attrs": map[string]string{"role": "listitem", "componentkey": fmt.Sprintf("SearchResults_card_%d", i)}},
			map[string]any{"tag": "a", "depth": 3, "attrs": map[string]string{"href": "/in/*"}, "text": "Aa·3 Aa·6 a·5 Aa·8"})
	}
	return nodes
}

func reportSample(t *testing.T, a *testApp, token, version string, nodes []map[string]any) {
	t.Helper()
	res := a.request(http.MethodPost, "/v1/companion/reads", token, map[string]any{"companionVersion": version,
		"reads":  []map[string]any{{"read": "people_search", "worked": 0, "failed": 1}},
		"sample": map[string]any{"read": "people_search", "nodes": nodes, "keys": []string{"hr.card", "hr.toolbar", "access.captcha", "made.up"}, "cut": false}})
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
}

// A sample from a companion before 1.23.3, holding the member ids LinkedIn
// names its results after: kept, without them.
func TestAnOlderCompanionsSampleIsKeptWithoutTheMemberIDsItHeld(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	nodes := sampleNodes()
	nodes[4]["attrs"] = map[string]string{"role": "listitem", "id": "SearchResultsACoAAExampleId0Zz9Yy8Xx7Ww6Vv5Uu4T"}
	reportSample(t, a, recruiter, "1.23.2", nodes)
	res := a.request(http.MethodGet, "/v1/companion/samples/people_search?companionVersion=1.23.2", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CompanionPageSample
	res.JSON(&got)
	require.Len(t, got.Nodes, 24, "the sample is kept")
	assert.NotContains(t, string(res.Body), "ACoAA", "never the member's id")
	assert.Equal(t, "listitem", (*got.Nodes[4].Attrs)["role"], "the rest of the element as it was")
}

func companionOverview(t *testing.T, a *testApp, token string) api.CompanionActions {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/companion/actions", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CompanionActions
	res.JSON(&got)
	return got
}

func TestAFailedReadsPageSampleIsKeptOnlyWhenItHoldsNothingPersonal(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	reportSample(t, a, recruiter, "1.23.0", sampleNodes())

	over := companionOverview(t, a, owner)
	require.Len(t, over.Reads, 1)
	assert.False(t, over.Reads[0].SampleAt.IsNull() || !over.Reads[0].SampleAt.IsSpecified(), "a sample is kept")
	path := "/v1/companion/samples/people_search?companionVersion=1.23.0"
	res := a.request(http.MethodGet, path, owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CompanionPageSample
	res.JSON(&got)
	assert.Len(t, got.Nodes, 24)
	assert.Equal(t, []string{"hr.card", "hr.toolbar", "access.captcha"}, got.Keys, "only places the server knows")
	assert.Equal(t, "{{company}}", *got.Nodes[2].Text)
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, path, recruiter, nil).Status, "owners and admins only")
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	theirs := a.request(http.MethodGet, path, other.Users[api.RoleOwner].Token, nil)
	assert.Equal(t, http.StatusNotFound, theirs.Status, "another agency never sees it")
	assert.Equal(t, api.ErrorCodeCOMPANIONNOSAMPLE, theirs.Error().Error.Code)

	// A companion that sent a person's name, a link to someone or another attribute: the counts kept, the sample not.
	for name, change := range map[string]func(n []map[string]any){
		"a name": func(n []map[string]any) { n[5]["text"] = "Nur Aisyah binti Abdullah" },
		"a link": func(n []map[string]any) {
			n[5]["attrs"] = map[string]string{"href": "https://www.linkedin.com/in/tan-mei-ling/"}
		},
		"a phone":    func(n []map[string]any) { n[5]["text"] = "+60 12-345 6789" },
		"data-name":  func(n []map[string]any) { n[5]["attrs"] = map[string]string{"data-name": "Priya Ramasamy"} },
		"an address": func(n []map[string]any) { n[5]["attrs"] = map[string]string{"aria-label": "Lives at 12 Jalan Ampang"} },
	} {
		nodes := sampleNodes()
		change(nodes)
		reportSample(t, a, recruiter, "1.23.0", nodes)
		res := a.request(http.MethodGet, path, owner, nil)
		res.JSON(&got)
		assert.Equal(t, "Aa·3 Aa·6 a·5 Aa·8", *got.Nodes[5].Text, "%s: the earlier sample stays", name)
		assert.NotContains(t, string(res.Body), "Aisyah", name)
	}
	assert.Equal(t, 6, companionOverview(t, a, owner).Reads[0].Failed, "the counts are kept")
	bad := a.request(http.MethodPost, "/v1/companion/reads", recruiter, map[string]any{"companionVersion": "1.23.0", "reads": []any{},
		"sample": map[string]any{"read": "people_search", "keys": []string{}, "nodes": []map[string]any{{"tag": "p", "depth": 0, "html": "<b>Mei</b>"}}}})
	assert.Equal(t, http.StatusBadRequest, bad.Status, "anything else in a sample is refused")

	var actions, changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(DISTINCT action, ' '), string_agg(changes::text, ' ')
		FROM audit_log WHERE tenant_id = $1 AND entity_type = 'companion_read'`, tenant.ID).Scan(&actions, &changes))
	assert.Equal(t, "companion_sample.kept", actions)
	assert.Contains(t, changes, `"elements": 24`)
	assert.NotContains(t, changes, "Aa·", "counts only")

	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE companion_page_sample SET kept_at = now() - interval '31 days' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, path, owner, nil).Status, "kept 30 days")
	_, err = a.modules.Companion.ForgetOldReads(ctx)
	require.NoError(t, err)
	var left int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM companion_page_sample WHERE tenant_id = $1`, tenant.ID).Scan(&left))
	assert.Zero(t, left, "forgotten by the upkeep")
}

func suggestFix(t *testing.T, a *testApp, token string, status int) api.CompanionFix {
	t.Helper()
	res := a.request(http.MethodPost, "/v1/companion/fixes", token, map[string]any{"read": "people_search", "companionVersion": "1.23.0"})
	require.Equal(t, status, res.Status, "%s", res.Body)
	var f api.CompanionFix
	if status == http.StatusOK {
		res.JSON(&f)
	}
	return f
}

func decideFix(t *testing.T, a *testApp, token, id, decision string, status int) api.CompanionFix {
	t.Helper()
	res := a.request(http.MethodPost, "/v1/companion/fixes/"+id+"/decision", token, map[string]any{"decision": decision})
	require.Equal(t, status, res.Status, "%s", res.Body)
	var f api.CompanionFix
	if status == http.StatusOK {
		res.JSON(&f)
	}
	return f
}

func servedLocations(t *testing.T, a *testApp, token string) api.CompanionPageLocations {
	t.Helper()
	var got api.CompanionPageLocations
	res := a.request(http.MethodGet, "/v1/companion/page-locations", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	return got
}

func fixAnswer(id string, outcome api.CompanionFixOutcome, proposals ...api.CompanionFixProposal) api.CompanionFixSuggestedJob {
	if proposals == nil {
		proposals = []api.CompanionFixProposal{}
	}
	return api.CompanionFixSuggestedJob{FixId: id, Outcome: outcome, Proposals: proposals, Model: nullable.NewNullableWithValue("some-model"),
		Error: nullable.NewNullNullable[string](), InputTokens: 900, OutputTokens: 60}
}

func TestAnOwnerAppliesTheAIsCheckedFixAndEveryCompanionOfTheAgencyGetsItUntilUndone(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	reportSample(t, a, recruiter, "1.23.0", sampleNodes())
	file := servedLocations(t, a, recruiter)

	suggestFix(t, a, recruiter, http.StatusForbidden)
	fix := suggestFix(t, a, owner, http.StatusOK)
	assert.Equal(t, api.CompanionFixStatusSuggesting, fix.Status)
	assert.Equal(t, fix.Id, suggestFix(t, a, admin, http.StatusOK).Id, "one being suggested is not asked for twice")

	job := claimAIJobWhere(t, aiConn, "fixId", fix.Id)
	require.Equal(t, string(api.JobKindCompanionSuggestFix), job.Kind)
	var asked api.CompanionSuggestFixJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	keys := make([]string, len(asked.Places))
	for i, p := range asked.Places {
		keys[i] = p.Key
	}
	assert.Equal(t, []string{"hr.card", "hr.cardName", "hr.cardTitle", "hr.cardPlace"}, keys,
		"the places the read looked for and those inside them, not those absent by design or that the companion clicks in")
	assert.Len(t, asked.Nodes, 24)
	require.NotNil(t, asked.UseAi)
	assert.True(t, *asked.UseAi)
	require.Len(t, *asked.Samples, 1)
	assert.True(t, (*asked.Samples)[0].Primary)

	card := []string{`[componentkey^="SearchResults_card_"][role="listitem"]`, "li.reusable-search__result-container"}
	answerAIJob(t, a, aiConn, job, api.JobKindCompanionFixSuggested, fixAnswer(fix.Id, api.CompanionFixOutcomeProposed,
		api.CompanionFixProposal{Key: "hr.card", Selectors: card, FoundBefore: 0, FoundAfter: 10},
		api.CompanionFixProposal{Key: "hr.toolbar", Selectors: []string{"[role=toolbar]"}, FoundAfter: 1}, // the companion clicks in it
		api.CompanionFixProposal{Key: "profile.name", Selectors: []string{"h2"}, FoundAfter: 1}))          // not asked about
	over := companionOverview(t, a, owner)
	require.NotEmpty(t, over.Fixes)
	ready := over.Fixes[0]
	assert.Equal(t, api.CompanionFixStatusReady, ready.Status)
	require.Len(t, ready.Changes, 1)
	medium := api.CompanionFixConfidenceMedium
	assert.Equal(t, api.CompanionFixChange{Key: "hr.card", Before: file.Find["hr.card"], After: card, FoundBefore: 0, FoundAfter: 10, Confidence: &medium}, ready.Changes[0])
	note, _ := ready.Note.Get()
	assert.Equal(t, companion.NoteOnePage, note, "how sure it is, said")
	assert.Equal(t, api.CompanionFixOriginOwner, ready.Origin)
	assert.Equal(t, api.CompanionFixEvidence{FailingPages: 1, Reporters: 1}, ready.Evidence)
	assert.Equal(t, file.Version, servedLocations(t, a, recruiter).Version, "nothing changes until it is applied")

	decideFix(t, a, recruiter, fix.Id, "apply", http.StatusForbidden)
	applied := decideFix(t, a, owner, fix.Id, "apply", http.StatusOK)
	assert.Equal(t, api.CompanionFixStatusApplied, applied.Status)
	served := servedLocations(t, a, recruiter)
	assert.Greater(t, served.Version, file.Version, "a version above the server's: every companion takes it")
	assert.Equal(t, card, served.Find["hr.card"])
	assert.Equal(t, file.Find["hr.toolbar"], served.Find["hr.toolbar"])
	require.NotNil(t, served.Heal, "a companion from 1.26.0 reads the fixes themselves")
	assert.Equal(t, file.Version, served.Heal.FileVersion)
	assert.Nil(t, file.Heal.Find, "without a fix the file is what is served")
	require.NotNil(t, served.Heal.Find, "what the fixes are laid over, as find has them in it")
	assert.Equal(t, file.Find, *served.Heal.Find)
	require.Len(t, served.Heal.Fixed, 1)
	assert.Equal(t, fix.Id, served.Heal.Fixed[0].Fix)
	assert.Equal(t, card, *served.Heal.Fixed[0].Value.Selectors)
	assert.Equal(t, file.Find["hr.card"], *served.Heal.Fixed[0].Base.Selectors, "used only over the value it was made for")
	assert.Equal(t, served.Version, companionOverview(t, a, owner).PageLocationsVersion)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	assert.Equal(t, file.Version, servedLocations(t, a, other.Users[api.RoleRecruiter].Token).Version, "another agency's companions are not touched")
	assert.Equal(t, api.ErrorCodeCOMPANIONFIXDECIDED, a.request(http.MethodPost, "/v1/companion/fixes/"+fix.Id+"/decision", owner,
		map[string]any{"decision": "apply"}).Error().Error.Code, "applied once")

	undone := decideFix(t, a, admin, fix.Id, "undo", http.StatusOK)
	assert.Equal(t, api.CompanionFixStatusUndone, undone.Status)
	back := servedLocations(t, a, recruiter)
	assert.Equal(t, file.Version, back.Version)
	assert.Equal(t, file.Find["hr.card"], back.Find["hr.card"], "the server's own again")

	var feature string
	var tokens int64
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT feature, input_tokens + output_tokens FROM ai_use WHERE source_id = $1`, fix.Id).
		Scan(&feature, &tokens))
	assert.Equal(t, companion.FixFeature, feature)
	assert.Equal(t, int64(960), tokens)
	var actions, changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(action, ' ' ORDER BY id), string_agg(changes::text, ' ')
		FROM audit_log WHERE entity_type = 'companion_fix' AND entity_id = $1`, fix.Id).Scan(&actions, &changes))
	assert.Equal(t, "companion_fix.asked companion_fix.suggested companion_fix.applied companion_fix.undone", actions)
	assert.NotContains(t, changes, "Aa·", "never the sample")
	assert.Contains(t, changes, "hr.card")
}

func TestWhenNoSelectorCanFixItHyPlugSaysSo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token

	assert.Equal(t, api.ErrorCodeCOMPANIONNOSAMPLE, a.request(http.MethodPost, "/v1/companion/fixes", owner,
		map[string]any{"read": "people_search", "companionVersion": "1.23.0"}).Error().Error.Code, "no sample: nothing to fix from")
	reportSample(t, a, recruiter, "1.23.0", sampleNodes())

	fix := suggestFix(t, a, owner, http.StatusOK)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "fixId", fix.Id), api.JobKindCompanionFixSuggested,
		fixAnswer(fix.Id, api.CompanionFixOutcomeNothingMissing))
	none := companionOverview(t, a, owner).Fixes[0]
	assert.Equal(t, api.CompanionFixStatusNoFix, none.Status)
	why, _ := none.Reason.Get()
	assert.Equal(t, companion.ReasonCompanion, why, "every place is found by the values HyPlug has: only the older companion reads it another way")
	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, "/v1/companion/fixes/"+fix.Id+"/decision", owner,
		map[string]any{"decision": "apply"}).Status, "nothing to apply")
	assert.Equal(t, api.CompanionFixStatusDismissed, decideFix(t, a, owner, fix.Id, "dismiss", http.StatusOK).Status)

	again := suggestFix(t, a, owner, http.StatusOK)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "fixId", again.Id), api.JobKindCompanionFixSuggested,
		fixAnswer(again.Id, api.CompanionFixOutcomeProposed, api.CompanionFixProposal{Key: "hr.card", Selectors: []string{"h1 { color: red }"}, FoundAfter: 3}))
	got := companionOverview(t, a, owner).Fixes[0]
	assert.Equal(t, api.CompanionFixStatusNoFix, got.Status, "the only selector was unsafe: no safe fix")
	why, _ = got.Reason.Get()
	assert.Equal(t, companion.ReasonNoSafeFix, why)
	checked := suggestFix(t, a, owner, http.StatusOK)
	answer := fixAnswer(checked.Id, api.CompanionFixOutcomeNoSafeFix)
	answer.Check = nullable.NewNullableWithValue("found more than one name")
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "fixId", checked.Id), api.JobKindCompanionFixSuggested, answer)
	why, _ = companionOverview(t, a, owner).Fixes[0].Reason.Get()
	assert.Equal(t, companion.ReasonNoSafeFix+" Most often: found more than one name.", why, "the check that failed, in plain words")

	third := suggestFix(t, a, owner, http.StatusOK)
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "fixId", third.Id), true, "RuntimeError: killed")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	failed := companionOverview(t, a, owner).Fixes[0]
	assert.Equal(t, api.CompanionFixStatusFailed, failed.Status, "never being suggested for ever")
	why, _ = failed.Reason.Get()
	assert.Equal(t, companion.ReasonGaveUp, why)

	noAI := newTestApp(t)
	elsewhere := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	reportSample(t, noAI, elsewhere.Users[api.RoleRecruiter].Token, "1.23.0", sampleNodes())
	nothing := suggestFix(t, noAI, elsewhere.Users[api.RoleOwner].Token, http.StatusOK)
	assert.Equal(t, api.CompanionFixStatusNoFix, nothing.Status, "no AI, and no page that shows what the places are: said at once")
	why, _ = nothing.Reason.Get()
	assert.Equal(t, companion.ReasonNoAI, why)
}
