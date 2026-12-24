package app_test

// LinkedIn healing (1.264.0): a read that keeps failing gets a fix made from
// the pages the companions sent, a sure one is tried with them, kept when the
// read works again and taken back when it does not; owners and admins choose
// how far HyPlug goes. All pages and names are made up.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const healVersion = "1.26.0"

// aboutPage is a company About page as the companion's sample holds it, with
// extra lines so that each is another page; changed: after LinkedIn's change.
func aboutPage(changed bool, extra int) []map[string]any {
	key, link := "pages.topCard.0", "/company/*"
	if changed {
		key = "org.header.0"
	}
	nodes := []map[string]any{
		{"tag": "main", "depth": 0},
		{"tag": "div", "depth": 1, "attrs": map[string]string{"componentkey": key}},
		{"tag": "h2", "depth": 2, "text": "Aa·6 Aa·8"},
		{"tag": "a", "depth": 2, "attrs": map[string]string{"href": link}, "text": "Home"},
		{"tag": "h2", "depth": 1, "text": "Overview"},
	}
	for range extra {
		nodes = append(nodes, map[string]any{"tag": "p", "depth": 1, "text": "a·4 a·9"})
	}
	return nodes
}

type healed struct {
	reads   map[string][2]int // read: worked, failed
	coped   map[string][2]int // of those that worked: rescued, doubted
	samples []map[string]any
	fixes   []map[string]any
	version string
}

func aboutSample(kind string, nodes []map[string]any) map[string]any {
	out := map[string]any{"read": "company_about", "kind": kind, "nodes": nodes, "keys": []string{"about.name", "messages.fileButton", "made.up"}}
	if kind != "failed" {
		out["found"] = map[string][]int{"about.name": {2}}
	}
	return out
}

func reportHeal(t *testing.T, a *testApp, token string, in healed) {
	t.Helper()
	reads := []map[string]any{}
	for read, n := range in.reads {
		reads = append(reads, map[string]any{"read": read, "worked": n[0], "failed": n[1], "rescued": in.coped[read][0], "doubted": in.coped[read][1]})
	}
	body := map[string]any{"companionVersion": healVersion, "reads": reads}
	if in.version != "" {
		body["companionVersion"] = in.version
	}
	if in.samples != nil {
		body["samples"] = in.samples
	}
	if in.fixes != nil {
		body["fixes"] = in.fixes
	}
	res := a.request(http.MethodPost, "/v1/companion/reads", token, body)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
}

func fixReads(id string, worked, failed, fellBack int, dropped bool) []map[string]any {
	return []map[string]any{{"fix": id, "dropped": dropped,
		"reads": []map[string]any{{"read": "company_about", "worked": worked, "failed": failed, "fellBack": fellBack}}}}
}

// breakAbout has the About read fail as LinkedIn's change would: a page it
// worked on kept from before, then two people's different failed pages.
func breakAbout(t *testing.T, a *testApp, tenant testutil.Tenant, version string) {
	t.Helper()
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	reportHeal(t, a, recruiter, healed{version: version, reads: map[string][2]int{"company_about": {1, 0}}, samples: []map[string]any{aboutSample("worked", aboutPage(false, 1))}})
	reportHeal(t, a, recruiter, healed{version: version, reads: map[string][2]int{"company_about": {0, 2}}, samples: []map[string]any{aboutSample("failed", aboutPage(true, 2))}})
	reportHeal(t, a, admin, healed{version: version, reads: map[string][2]int{"company_about": {0, 1}}, samples: []map[string]any{aboutSample("failed", aboutPage(true, 3))}})
}

var newName = map[string]any{"v": 1, "from": "main", "steps": []map[string]any{{"find": `[componentkey^="org.header"] h2`}, {"keep": "visible"}}}

func nameRecipe(t *testing.T) *[]api.CompanionFindRecipe {
	t.Helper()
	data, err := json.Marshal([]any{newName})
	require.NoError(t, err)
	var out []api.CompanionFindRecipe
	require.NoError(t, json.Unmarshal(data, &out))
	return &out
}

// aboutAnswer is the worker's answer: a new recipe of the company's name,
// right on each page sent.
func aboutAnswer(t *testing.T, asked api.CompanionSuggestFixJob, key string, sure api.CompanionFixConfidence) api.CompanionFixSuggestedJob {
	t.Helper()
	source := api.CompanionFixSourceSeed
	results := make([]api.CompanionFixResult, len(*asked.Samples))
	for i, s := range *asked.Samples {
		results[i] = api.CompanionFixResult{Sample: s.Id, Kind: s.Kind, Passed: true, Found: 1}
	}
	return fixAnswer(asked.FixId, api.CompanionFixOutcomeProposed, api.CompanionFixProposal{Key: key, Selectors: []string{}, Recipes: nameRecipe(t),
		Confidence: &sure, Source: &source, FoundAfter: 1, Results: &results})
}

func newestFix(t *testing.T, a *testApp, token string) api.CompanionFix {
	t.Helper()
	fixes := companionOverview(t, a, token).Fixes
	require.NotEmpty(t, fixes)
	return fixes[0]
}

// tried breaks the About read and has its fix made and tried.
func tried(t *testing.T, a *testApp, aiConn *pgx.Conn, tenant testutil.Tenant) api.CompanionFix {
	t.Helper()
	breakAbout(t, a, tenant, healVersion)
	owner := tenant.Users[api.RoleOwner].Token
	fix := newestFix(t, a, owner)
	job := claimAIJobWhere(t, aiConn, "fixId", fix.Id)
	var asked api.CompanionSuggestFixJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	answerAIJob(t, a, aiConn, job, api.JobKindCompanionFixSuggested, aboutAnswer(t, asked, "about.name", api.CompanionFixConfidenceHigh))
	fix = newestFix(t, a, owner)
	why, _ := fix.Note.Get()
	require.Equal(t, api.CompanionFixStatusTrial, fix.Status, "%s", why)
	return fix
}

func companionAudit(t *testing.T, tenantID string) (actions []string, changes string) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT array_agg(action ORDER BY id), string_agg(changes::text, ' ')
		FROM audit_log WHERE tenant_id = $1 AND entity_type IN ('companion_fix', 'companion_read', 'companion_self_heal')`, tenantID).Scan(&actions, &changes))
	return actions, changes
}

func TestAReadThatKeepsFailingGetsAFixMadeFromSeveralPagesAndTriedOnlyByItsAgency(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	file := servedLocations(t, a, recruiter)
	require.NotNil(t, file.Heal, "it tells a newer companion this HyPlug heals")
	assert.Equal(t, 1, file.Heal.V)
	assert.Empty(t, file.Heal.Fixed)
	assert.Nil(t, file.Heal.Trial)
	assert.Empty(t, file.Heal.Baseline, "no read used yet: nothing to ask for")

	breakAbout(t, a, tenant, healVersion)
	assert.Equal(t, []string{"company_about"}, servedLocations(t, a, recruiter).Heal.Baseline, "used and working lately: a page it works on is wanted")
	fix := newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusSuggesting, fix.Status, "nobody asked")
	assert.Equal(t, api.CompanionFixOriginAuto, fix.Origin)
	assert.Equal(t, api.CompanionFixEvidence{FailingPages: 2, WorkingPages: 1, Reporters: 2}, fix.Evidence)

	job := claimAIJobWhere(t, aiConn, "fixId", fix.Id)
	var asked api.CompanionSuggestFixJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.Len(t, *asked.Samples, 3)
	assert.True(t, (*asked.Samples)[0].Primary)
	assert.Equal(t, []string{"about.name", "messages.fileButton"}, (*asked.Samples)[0].Keys, "only places the server knows")
	var kinds []string
	for _, s := range *asked.Samples {
		kinds = append(kinds, string(s.Kind))
		if s.Kind == api.CompanionSampleKindWorked {
			assert.Equal(t, api.CompanionSampleFound{"about.name": {2}}, s.Found, "what the place was where the read worked")
		}
	}
	assert.ElementsMatch(t, []string{"failed", "failed", "worked"}, kinds)
	require.Len(t, *asked.RecipePlaces, 1)
	assert.Equal(t, "about.name", (*asked.RecipePlaces)[0].Key)
	assert.Empty(t, asked.Places, "never one the companion clicks")
	assert.NotContains(t, string(job.Payload), "usr_", "never who reported a page")

	answerAIJob(t, a, aiConn, job, api.JobKindCompanionFixSuggested, aboutAnswer(t, asked, "about.name", api.CompanionFixConfidenceHigh))
	fix = newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusTrial, fix.Status, "sure: tried by itself")
	trial, err := fix.Trial.Get()
	require.NoError(t, err)
	assert.InDelta(t, 48, trial.EndsAt.Sub(trial.StartedAt).Hours(), 0.01)
	served := servedLocations(t, a, recruiter)
	assert.Equal(t, file.Version, served.Version, "an older companion is not part of a trial")
	assert.Equal(t, file.Find, served.Find)
	assert.Empty(t, served.Heal.Fixed)
	require.NotNil(t, served.Heal.Trial)
	assert.Equal(t, fix.Id, served.Heal.Trial.Id)
	require.Len(t, served.Heal.Trial.Fixed, 1)
	got := served.Heal.Trial.Fixed[0]
	assert.Equal(t, "about.name", got.Key)
	assert.Equal(t, *nameRecipe(t), *got.Value.Recipes)
	assert.NotEmpty(t, *got.Base.Recipes, "over the value it was made for only")
	other := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	assert.Nil(t, servedLocations(t, a, other.Users[api.RoleRecruiter].Token).Heal.Trial, "another agency's companions try nothing")
	assert.Empty(t, companionOverview(t, a, other.Users[api.RoleOwner].Token).Fixes)

	actions, changes := companionAudit(t, tenant.ID)
	assert.Equal(t, []string{"companion_sample.kept", "companion_sample.kept", "companion_sample.kept", "companion_fix.asked", "companion_fix.suggested",
		"companion_fix.trial_started"}, actions)
	assert.NotContains(t, changes, "Aa·", "counts and place names only")
	assert.NotContains(t, changes, "org.header")
}

func TestAPageLinkedInChangedForSomePeopleOnlyIsFixedToo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	inTheHourlyRound := func() (due bool) {
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT EXISTS (SELECT 1 FROM companion_heal_due() WHERE tenant_id = $1)`, tenant.ID).Scan(&due))
		return due
	}
	reportHeal(t, a, owner, healed{reads: map[string][2]int{"company_about": {14, 0}}})
	breakAbout(t, a, tenant, healVersion)
	assert.Empty(t, companionOverview(t, a, owner).Fixes, "3 of 18 reads failed: fewer than one in five")
	assert.False(t, inTheHourlyRound())
	reportHeal(t, a, tenant.Users[api.RoleRecruiter].Token, healed{reads: map[string][2]int{"company_about": {0, 1}},
		samples: []map[string]any{aboutSample("failed", aboutPage(true, 4))}})
	assert.Equal(t, api.CompanionFixStatusSuggesting, newestFix(t, a, owner).Status, "4 of 19: the others' page has not changed yet")
	assert.True(t, inTheHourlyRound())
}

func TestATriedFixIsKeptOnceTheReadWorksForAnHourAndTheOwnersAreTold(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	fix := tried(t, a, aiConnFor(t), tenant)

	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {4, 0}}, fixes: fixReads(fix.Id, 4, 0, 0, false)})
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {1, 1}}, fixes: fixReads(fix.Id, 1, 1, 0, false)})
	got := newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusTrial, got.Status, "it works, but not for an hour yet")
	trial, err := got.Trial.Get()
	require.NoError(t, err)
	assert.Equal(t, []api.CompanionFixReadCount{{Read: "company_about", Worked: 5, Failed: 1}}, trial.Reads)

	a.modules.Companion.UseClock(func() time.Time { return time.Now().Add(61 * time.Minute) })
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {2, 0}}, fixes: fixReads(fix.Id, 2, 0, 0, false)})
	got = newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusApplied, got.Status)
	served := servedLocations(t, a, recruiter)
	assert.Nil(t, served.Heal.Trial)
	require.Len(t, served.Heal.Fixed, 1)
	assert.Equal(t, "about.name", served.Heal.Fixed[0].Key)
	assert.Equal(t, *nameRecipe(t), *served.Heal.Fixed[0].Value.Recipes)

	bell := a.bellOf(t, owner, api.NotificationKindLinkedinFix)
	require.Len(t, bell, 1)
	assert.Equal(t, "LinkedIn fix kept: company page", bell[0].Title)
	assert.Empty(t, a.bellOf(t, recruiter, api.NotificationKindLinkedinFix), "owners and admins only")
	actions, _ := companionAudit(t, tenant.ID)
	assert.Equal(t, "companion_fix.kept", actions[len(actions)-1])
	require.Equal(t, api.CompanionFixStatusUndone, decideFix(t, a, owner, fix.Id, "undo", http.StatusOK).Status, "an owner can still undo it")
	assert.Empty(t, servedLocations(t, a, recruiter).Heal.Fixed)
}

func TestATriedFixIsTakenBackAsSoonAsReadsGoWrongWithIt(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		reports []healed
		why     string
	}{
		"the read still fails": {[]healed{{reads: map[string][2]int{"company_about": {1, 3}}, fixes: fixReads("", 1, 1, 3, false)}},
			companion.RolledBackReason(companion.WhyTarget, "")},
		"another read goes wrong": {[]healed{{reads: map[string][2]int{"profile": {0, 3}}, fixes: []map[string]any{{"fix": "",
			"reads": []map[string]any{{"read": "company_about", "worked": 5, "failed": 0, "fellBack": 0}, {"read": "profile", "worked": 0, "failed": 3, "fellBack": 0}}}}}},
			companion.RolledBackReason(companion.WhyCollateral, "profile")},
		"two companions stopped trying it": {[]healed{{fixes: fixReads("", 4, 0, 1, true)}, {fixes: fixReads("", 4, 0, 1, true)}},
			companion.RolledBackReason(companion.WhyDropped, "")},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t, matchingOn)
			tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
			owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
			fix := tried(t, a, aiConnFor(t), tenant)
			for _, r := range c.reports {
				for _, f := range r.fixes {
					f["fix"] = fix.Id
				}
				reportHeal(t, a, recruiter, r)
			}
			got := newestFix(t, a, owner)
			assert.Equal(t, api.CompanionFixStatusRolledBack, got.Status, "in the same report")
			why, _ := got.Reason.Get()
			assert.Equal(t, c.why, why)
			assert.Nil(t, servedLocations(t, a, recruiter).Heal.Trial, "no companion uses it any more")
			bell := a.bellOf(t, owner, api.NotificationKindLinkedinFix)
			require.Len(t, bell, 1)
			assert.Equal(t, "LinkedIn fix taken back: company page", bell[0].Title)
			reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 5}}})
			assert.Len(t, companionOverview(t, a, owner).Fixes, 1, "not asked for again within a day")
		})
	}
}

func TestOwnersKeepOrStopATrialNowAndRecruitersCannot(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	kept := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	fix := tried(t, a, aiConn, kept)
	decideFix(t, a, kept.Users[api.RoleRecruiter].Token, fix.Id, "apply", http.StatusForbidden)
	assert.Equal(t, api.CompanionFixStatusApplied, decideFix(t, a, kept.Users[api.RoleAdmin].Token, fix.Id, "apply", http.StatusOK).Status, "Keep now")
	require.Len(t, servedLocations(t, a, kept.Users[api.RoleRecruiter].Token).Heal.Fixed, 1)

	stopped := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	fix = tried(t, a, aiConn, stopped)
	owner := stopped.Users[api.RoleOwner].Token
	got := decideFix(t, a, owner, fix.Id, "undo", http.StatusOK)
	assert.Equal(t, api.CompanionFixStatusRolledBack, got.Status, "Stop")
	why, _ := got.Reason.Get()
	assert.Equal(t, companion.RolledBackReason(companion.WhyOwner, ""), why)
	assert.Empty(t, a.bellOf(t, owner, api.NotificationKindLinkedinFix), "an owner's own decision is no news")
	assert.Nil(t, servedLocations(t, a, owner).Heal.Trial)
}

func TestATrialNobodyReadsEnoughForIsLeftToTheOwner(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	fix := tried(t, a, aiConnFor(t), tenant)
	reportHeal(t, a, owner, healed{fixes: fixReads(fix.Id, 1, 0, 0, false)})
	a.modules.Companion.UseClock(func() time.Time { return time.Now().Add(48*time.Hour + time.Minute) })
	assert.Nil(t, servedLocations(t, a, owner).Heal.Trial, "over: no companion uses it, looked after yet or not")
	require.NoError(t, a.modules.Companion.Heal(context.Background(), tenant.ID), "the hourly round")
	got := newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusReady, got.Status)
	note, _ := got.Note.Get()
	assert.Equal(t, companion.NoteNoReads, note)
	assert.Equal(t, api.CompanionFixStatusApplied, decideFix(t, a, owner, fix.Id, "apply", http.StatusOK).Status)
}
