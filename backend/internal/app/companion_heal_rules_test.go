package app_test

// LinkedIn healing (1.264.0): what holds HyPlug back (the agency's choice, a
// fix not sure enough, a place only an owner may change, older companions),
// what it never serves, and the pages it keeps.

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func selfHeal(t *testing.T, a *testApp, token string) api.CompanionSelfHeal {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/companion/self-heal", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CompanionSelfHeal
	res.JSON(&got)
	return got
}

func setSelfHeal(t *testing.T, a *testApp, token, mode string, version, status int) api.CompanionSelfHeal {
	t.Helper()
	res := a.request(http.MethodPut, "/v1/companion/self-heal", token, map[string]any{"mode": mode, "version": version})
	require.Equal(t, status, res.Status, "%s", res.Body)
	var got api.CompanionSelfHeal
	if status == http.StatusOK {
		res.JSON(&got)
	}
	return got
}

// answeredFix answers the newest fix's job with a new place for key, as sure as said.
func answeredFix(t *testing.T, a *testApp, aiConn *pgx.Conn, owner, key string, sure api.CompanionFixConfidence) api.CompanionFix {
	t.Helper()
	return answeredWith(t, a, aiConn, owner, key, sure, nameRecipe(t))
}

func answeredWith(t *testing.T, a *testApp, aiConn *pgx.Conn, owner, key string, sure api.CompanionFixConfidence, recipes *[]api.CompanionFindRecipe) api.CompanionFix {
	t.Helper()
	job := claimAIJobWhere(t, aiConn, "fixId", newestFix(t, a, owner).Id)
	var asked api.CompanionSuggestFixJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	answer := aboutAnswer(t, asked, key, sure)
	answer.Proposals[0].Recipes = recipes
	answerAIJob(t, a, aiConn, job, api.JobKindCompanionFixSuggested, answer)
	return newestFix(t, a, owner)
}

func TestAnAgencyChoosesHowFarHyPlugGoesByItself(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	assert.Equal(t, api.CompanionSelfHeal{Mode: "trial", Version: 0, AiReady: true, TrialCapable: false}, selfHeal(t, a, owner), "it tries, until someone chooses")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/companion/self-heal", recruiter, nil).Status)
	setSelfHeal(t, a, recruiter, "off", 0, http.StatusForbidden)
	setSelfHeal(t, a, owner, "always", 0, http.StatusBadRequest)

	off := setSelfHeal(t, a, owner, "off", 0, http.StatusOK)
	assert.Equal(t, 1, off.Version)
	res := a.request(http.MethodPut, "/v1/companion/self-heal", admin, map[string]any{"mode": "trial", "version": 0})
	assert.Equal(t, http.StatusConflict, res.Status, "someone else changed it")
	assert.Equal(t, api.ErrorCodeCOMPANIONSELFHEALCHANGED, res.Error().Error.Code)
	breakAbout(t, a, tenant, healVersion)
	assert.Empty(t, companionOverview(t, a, owner).Fixes, "off: nothing until someone asks")
	assert.Empty(t, servedLocations(t, a, recruiter).Heal.Baseline, "nor any page asked for")
	assert.True(t, selfHeal(t, a, owner).TrialCapable, "a companion that can try fixes told its reads")

	setSelfHeal(t, a, admin, "suggest", 1, http.StatusOK)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 1}}})
	fix := answeredFix(t, a, aiConn, owner, "about.name", api.CompanionFixConfidenceHigh)
	assert.Equal(t, api.CompanionFixStatusReady, fix.Status, "suggested only")
	note, _ := fix.Note.Get()
	assert.Equal(t, companion.NoteSuggest, note)
	assert.Nil(t, servedLocations(t, a, recruiter).Heal.Trial)
	bell := a.bellOf(t, owner, api.NotificationKindLinkedinFix)
	require.Len(t, bell, 1)
	assert.Equal(t, "LinkedIn fix ready to apply: company page", bell[0].Title)

	setSelfHeal(t, a, owner, "trial", 2, http.StatusOK)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 1}}})
	assert.Equal(t, api.CompanionFixStatusTrial, newestFix(t, a, owner).Status, "it waited for that only: tried now")
	setSelfHeal(t, a, owner, "off", 3, http.StatusOK)
	fix = newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusReady, fix.Status, "a trial stops when HyPlug may no longer try")
	assert.Nil(t, servedLocations(t, a, recruiter).Heal.Trial)

	var changes []string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT array_agg(changes #>> '{mode,from}' || ' ' || (changes #>> '{mode,to}') ORDER BY id)
		FROM audit_log WHERE tenant_id = $1 AND action = 'companion_self_heal.changed'`, tenant.ID).Scan(&changes))
	assert.Equal(t, []string{"trial off", "off suggest", "suggest trial", "trial off"}, changes)
}

func TestAFixThatIsNotSureOrDecidesWhoIsReadWaitsForAnOwner(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	noteOf := func(f api.CompanionFix) string { n, _ := f.Note.Get(); return n }

	unsure := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	breakAbout(t, a, unsure, healVersion)
	fix := answeredFix(t, a, aiConn, unsure.Users[api.RoleOwner].Token, "about.name", api.CompanionFixConfidenceMedium)
	assert.Equal(t, api.CompanionFixStatusReady, fix.Status)
	assert.Equal(t, companion.NoteUnsure, noteOf(fix))

	older := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	breakAbout(t, a, older, "1.25.2")
	fix = answeredFix(t, a, aiConn, older.Users[api.RoleOwner].Token, "about.name", api.CompanionFixConfidenceHigh)
	assert.Equal(t, api.CompanionFixStatusReady, fix.Status, "no companion of theirs can try it")
	assert.Equal(t, companion.NoteCompanion, noteOf(fix))
	reportHeal(t, a, older.Users[api.RoleRecruiter].Token, healed{reads: map[string][2]int{"company_about": {0, 1}}})
	assert.Equal(t, api.CompanionFixStatusTrial, newestFix(t, a, older.Users[api.RoleOwner].Token).Status, "tried once one can")

	who := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := who.Users[api.RoleOwner].Token
	page := func(kind string, extra int) map[string]any {
		s := aboutSample(kind, aboutPage(kind == "failed", extra))
		s["read"], s["keys"] = "people_search", []string{"hr.person.name"}
		if kind != "failed" {
			s["found"] = map[string][]int{"hr.person.name": {2}}
		}
		return s
	}
	reportHeal(t, a, who.Users[api.RoleRecruiter].Token, healed{reads: map[string][2]int{"people_search": {1, 0}}, samples: []map[string]any{page("worked", 1)}})
	reportHeal(t, a, who.Users[api.RoleRecruiter].Token, healed{reads: map[string][2]int{"people_search": {0, 2}}, samples: []map[string]any{page("failed", 2)}})
	reportHeal(t, a, who.Users[api.RoleAdmin].Token, healed{reads: map[string][2]int{"people_search": {0, 1}}, samples: []map[string]any{page("failed", 3)}})
	fix = answeredFix(t, a, aiConn, owner, "hr.person.name", api.CompanionFixConfidenceHigh)
	assert.Equal(t, api.CompanionFixStatusReady, fix.Status, "sure, but it decides who is read: never tried by itself")
	assert.Equal(t, companion.NoteOwnerPlace, noteOf(fix))
	assert.Nil(t, servedLocations(t, a, owner).Heal.Trial)
	assert.Equal(t, api.CompanionFixStatusApplied, decideFix(t, a, owner, fix.Id, "apply", http.StatusOK).Status)
	assert.Equal(t, "hr.person.name", servedLocations(t, a, owner).Heal.Fixed[0].Key)
}

func TestWithoutTheAIAFixIsMadeFromTheWorkingPagesAloneAndAClickedPlaceIsForADeveloper(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	breakAbout(t, a, tenant, healVersion)
	job := claimAIJobWhere(t, aiConn, "fixId", newestFix(t, a, owner).Id)
	var asked api.CompanionSuggestFixJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.NotNil(t, asked.UseAi)
	assert.False(t, *asked.UseAi)
	assert.Nil(t, asked.Ai)
	assert.False(t, selfHeal(t, a, owner).AiReady)

	pdf := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner = pdf.Users[api.RoleOwner].Token
	page := func(extra int) map[string]any {
		s := aboutSample("failed", aboutPage(true, extra))
		s["read"], s["keys"] = "profile_pdf", []string{"pdf.menuItem"}
		return s
	}
	for i, role := range []api.Role{api.RoleRecruiter, api.RoleAdmin, api.RoleRecruiter} {
		reportHeal(t, a, pdf.Users[role].Token, healed{reads: map[string][2]int{"profile_pdf": {0, 2}}, samples: []map[string]any{page(i)}})
	}
	fixes := companionOverview(t, a, owner).Fixes
	require.Len(t, fixes, 1, "said once a day")
	assert.Equal(t, api.CompanionFixStatusNoFix, fixes[0].Status, "every place of it is clicked: nothing HyPlug may change")
	why, _ := fixes[0].Reason.Get()
	assert.Equal(t, companion.ReasonDeveloper, why)
	var jobs int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = $2`, pdf.ID,
		string(api.JobKindCompanionSuggestFix)).Scan(&jobs))
	assert.Zero(t, jobs, "no AI asked")
	problems, err := a.modules.Companion.HealProblems(context.Background())
	require.NoError(t, err)
	var lines []string
	for _, p := range problems {
		lines = append(lines, p.Text)
	}
	assert.Contains(t, strings.Join(lines, "\n"), "no fix could be made of the profile PDF read at 1 company: a developer should look")
}

// What a companion before 1.26.0 sends still counts, without a client's page
// name; the same page is kept once, and only a few of a read.
func TestThePagesAReadFailedOnAreKeptOnceAFewAtMostAndWithoutAClientsName(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	nodes := sampleNodes()
	nodes = append(nodes, map[string]any{"tag": "a", "depth": 1, "attrs": map[string]string{"href": "/company/bluewater-logistics/"}, "text": "Home"})
	reportSample(t, a, recruiter, "1.25.2", nodes)
	reportSample(t, a, recruiter, "1.25.2", nodes)
	res := a.request(http.MethodGet, "/v1/companion/samples/people_search?companionVersion=1.25.2", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.NotContains(t, string(res.Body), "bluewater", "a client's page name")
	kept := func(read, kind string) (n int, all string) {
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*), coalesce(string_agg(nodes::text, ''), '') FROM companion_heal_sample
			WHERE tenant_id = $1 AND read = $2 AND kind = $3`, tenant.ID, read, kind).Scan(&n, &all))
		return n, all
	}
	n, all := kept("people_search", "failed")
	assert.Equal(t, 1, n, "the same page once")
	assert.NotContains(t, all, "bluewater")
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE companion_heal_sample SET kept_at = now() - interval '3 days' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	reportSample(t, a, recruiter, "1.26.0", nodes)
	var today bool
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) = 1 AND bool_and(kept_at > now() - interval '1 hour' AND companion_version = '1.26.0')
		FROM companion_heal_sample WHERE tenant_id = $1`, tenant.ID).Scan(&today))
	assert.True(t, today, "a page it still fails on counts from the last time, or the read would not be fixed")

	for i := range 8 {
		for _, kind := range []string{"failed", "rescued", "worked"} {
			reportHeal(t, a, recruiter, healed{samples: []map[string]any{aboutSample(kind, aboutPage(kind == "failed", 10*len(kind)+i))}})
		}
	}
	for kind, most := range map[string]int{"failed": 5, "rescued": 3, "worked": 3} {
		n, _ := kept("company_about", kind)
		assert.Equal(t, most, n, kind)
	}
	bad := aboutPage(true, 90)
	bad[2]["text"] = "Dana Lim"
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {1, 0}}, samples: []map[string]any{aboutSample("rescued", bad), aboutSample("worked", aboutPage(false, 91))}})
	_, all = kept("company_about", "rescued")
	assert.NotContains(t, all, "Dana", "a page with a person's name is never kept")
	_, all = kept("company_about", "worked")
	assert.Equal(t, 1, strings.Count(all, strings.Repeat(`{"tag": "p", "text": "a·4 a·9", "depth": 1}, `, 90)), "the others of the report are")

	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE companion_heal_sample SET kept_at = now() - interval '15 days' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	_, err = a.modules.Companion.ForgetOldReads(ctx)
	require.NoError(t, err)
	n, _ = kept("company_about", "worked")
	assert.Zero(t, n, "14 days after they were last seen")
}

// The report with every field a companion sends (testdata/healcases.json; its
// own test sends exactly these): one it did not know would refuse it whole.
func TestAReportWithEveryFieldACompanionSendsIsTakenWhole(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	data, err := os.ReadFile("../modules/companion/testdata/healcases.json")
	require.NoError(t, err)
	var shared struct {
		Report map[string]any `json:"report"`
	}
	require.NoError(t, json.Unmarshal(data, &shared))
	res := a.request(http.MethodPost, "/v1/companion/reads", tenant.Users[api.RoleRecruiter].Token, shared.Report)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	overview := companionOverview(t, a, tenant.Users[api.RoleOwner].Token)
	i := slices.IndexFunc(overview.Reads, func(r api.CompanionReadCount) bool { return r.Read == "company_about" })
	require.GreaterOrEqual(t, i, 0)
	got := overview.Reads[i]
	assert.Equal(t, []int{7, 4, 2, 1}, []int{got.Worked, got.Failed, got.Rescued, got.Doubted})
	var kinds []string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT array_agg(kind ORDER BY kind) FROM companion_heal_sample WHERE tenant_id = $1`, tenant.ID).Scan(&kinds))
	assert.Equal(t, []string{"failed", "rescued", "worked"}, kinds, "each page is kept")
}

// Before 1.264.0 a fix could change what the companion clicks (the messages'
// Download button): such a fix is no longer served, and is set aside. (Not
// parallel: the hourly round looks after every company's fixes.)
func TestAnEarlierFixOfWhatTheCompanionClicksIsNoLongerUsed(t *testing.T) {
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	file := servedLocations(t, a, owner)
	put := func(id, key, selector string) {
		_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO companion_fix (id, tenant_id, read, companion_version, status, changes, asked_by, decided_by, decided_at)
			VALUES ($1, $2, 'people_search', '1.25.2', 'applied', '[]', $3, $3, now())`, id, tenant.ID, tenant.Users[api.RoleOwner].ID)
		require.NoError(t, err)
		_, err = testutil.Current.Admin.Exec(ctx, `INSERT INTO companion_page_override (tenant_id, key, selectors, fix_id, applied_by) VALUES ($1, $2, $3, $4, $5)`,
			tenant.ID, key, []string{selector}, id, tenant.Users[api.RoleOwner].ID)
		require.NoError(t, err)
	}
	var clicked, card, header string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT new_id('cfx'), new_id('cfx'), new_id('cfx')`).Scan(&clicked, &card, &header))
	put(clicked, "messages.fileButton", "button.wrong-one")
	put(card, "jobs.card", "div.new-card")
	put(header, "company.header", "div.new-header")
	served := servedLocations(t, a, owner)
	assert.Equal(t, file.Find["messages.fileButton"], served.Find["messages.fileButton"], "at once, before the hourly round")
	assert.Equal(t, []string{"div.new-card"}, served.Find["jobs.card"], "another applied fix stays")
	assert.Equal(t, []string{"div.new-header"}, served.Find["company.header"], "nothing is clicked there: which part of the page names the company")
	require.Len(t, served.Heal.Fixed, 2)

	_, err := a.modules.Companion.HealSweep(ctx)
	require.NoError(t, err)
	status := map[string]string{}
	for _, f := range companionOverview(t, a, owner).Fixes {
		status[f.Id] = string(f.Status)
	}
	assert.Equal(t, "applied", status[card])
	assert.Equal(t, "applied", status[header])
	assert.Equal(t, []string{"div.new-header"}, servedLocations(t, a, owner).Find["company.header"], "and after it")
	bell := a.bellOf(t, owner, api.NotificationKindLinkedinFix)
	require.Len(t, bell, 1, "HyPlug took a fix they applied away: they hear it")
	assert.Equal(t, companion.ReasonPinned, bell[0].Detail)
	var reason, base string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT status || ': ' || reason FROM companion_fix WHERE id = $1`, clicked).Scan(&reason))
	assert.Equal(t, "undone: "+companion.ReasonPinned, reason)
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT base::text FROM companion_page_override WHERE fix_id = $1`, card).Scan(&base))
	assert.Contains(t, base, file.Find["jobs.card"][0], "the value it is used over from now on")

	// A HyPlug update changed the place itself: the fix made for the earlier value goes.
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE companion_page_override SET base = '{"selectors": ["li.before"]}' WHERE fix_id = $1`, card)
	require.NoError(t, err)
	assert.Equal(t, file.Find["jobs.card"], servedLocations(t, a, owner).Find["jobs.card"])
	require.NoError(t, a.modules.Companion.Heal(ctx, tenant.ID))
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT status || ': ' || reason FROM companion_fix WHERE id = $1`, card).Scan(&reason))
	assert.Equal(t, "undone: "+companion.ReasonUpdated, reason)
}

func TestAnAppliedFixTheCompanionsFallBackFromIsUndone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	fix := tried(t, a, aiConnFor(t), tenant)
	decideFix(t, a, owner, fix.Id, "apply", http.StatusOK)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {4, 0}}, fixes: fixReads(fix.Id, 1, 0, 3, false)})
	assert.Equal(t, api.CompanionFixStatusApplied, newestFix(t, a, owner).Status, "one person's report is not enough")
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	reportHeal(t, a, other.Users[api.RoleRecruiter].Token, healed{fixes: fixReads(fix.Id, 0, 0, 9, false)})
	assert.Equal(t, api.CompanionFixStatusApplied, newestFix(t, a, owner).Status, "another agency's report counts for nothing")
	reportHeal(t, a, tenant.Users[api.RoleAdmin].Token, healed{reads: map[string][2]int{"company_about": {2, 0}}, fixes: fixReads(fix.Id, 0, 0, 2, false)})
	got := newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusUndone, got.Status)
	why, _ := got.Reason.Get()
	assert.Equal(t, companion.ReasonStopped, why)
	assert.Empty(t, servedLocations(t, a, recruiter).Heal.Fixed)
	actions, _ := companionAudit(t, tenant.ID)
	assert.Equal(t, "companion_fix.undone_auto", actions[len(actions)-1])
	bell := a.bellOf(t, owner, api.NotificationKindLinkedinFix)
	require.Len(t, bell, 1, "the owner applied it: they hear that it no longer is")
	assert.Equal(t, "LinkedIn fix taken back: company page", bell[0].Title)
	assert.Equal(t, companion.ReasonStopped, bell[0].Detail)
	// And the server's alert email (of a read no other test has fixes of: it counts every agency's).
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE companion_fix SET read = 'recruiter' WHERE id = $1`, fix.Id)
	require.NoError(t, err)
	problems, err := a.modules.Companion.HealProblems(context.Background())
	require.NoError(t, err)
	i := slices.IndexFunc(problems, func(p alerts.Problem) bool { return p.Key == "companion-fix-stopped-recruiter" })
	require.GreaterOrEqual(t, i, 0)
	assert.Contains(t, problems[i].Text, "did not work and was taken back at 1 company")
}

// fixesWereDaysAgo has every fix of an agency asked for and decided that much earlier.
func fixesWereDaysAgo(t *testing.T, tenantID string, days int) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE companion_fix SET asked_at = asked_at - make_interval(days => $2),
		decided_at = decided_at - make_interval(days => $2) WHERE tenant_id = $1`, tenantID, days)
	require.NoError(t, err)
}

func TestAFixAnOwnerStoppedIsNotTriedAgainByItself(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	stopped := tried(t, a, aiConn, tenant)
	decideFix(t, a, owner, stopped.Id, "undo", http.StatusOK)
	fixesWereDaysAgo(t, tenant.ID, 8)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 3}}})
	again := answeredFix(t, a, aiConn, owner, "about.name", api.CompanionFixConfidenceHigh)
	require.NotEqual(t, stopped.Id, again.Id, "a week later it looks again")
	assert.Equal(t, api.CompanionFixStatusReady, again.Status)
	note, _ := again.Note.Get()
	assert.Equal(t, companion.NoteRefused, note)
	assert.Nil(t, servedLocations(t, a, recruiter).Heal.Trial)
}

func TestAFixANewerOneReplacedIsNoRefusalAndHealingGoesOn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	first := tried(t, a, aiConn, tenant)
	decideFix(t, a, owner, first.Id, "apply", http.StatusOK)
	fixesWereDaysAgo(t, tenant.ID, 2)
	res := a.request(http.MethodPost, "/v1/companion/fixes", owner, map[string]any{"read": "company_about", "companionVersion": healVersion})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	other := nameRecipe(t)
	(*other)[0].Steps = (*other)[0].Steps[:1]
	second := answeredWith(t, a, aiConn, owner, "about.name", api.CompanionFixConfidenceHigh, other)
	decideFix(t, a, owner, second.Id, "apply", http.StatusOK)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 3}}, samples: []map[string]any{aboutSample("failed", aboutPage(true, 5))}})
	require.Equal(t, second.Id, newestFix(t, a, owner).Id, "one page since then: those from before it show the change it is for")
	reportHeal(t, a, tenant.Users[api.RoleAdmin].Token, healed{reads: map[string][2]int{"company_about": {0, 1}},
		samples: []map[string]any{aboutSample("failed", aboutPage(true, 6))}})
	require.NotEqual(t, second.Id, newestFix(t, a, owner).Id, "LinkedIn changed again: it looks by itself")
	third := answeredFix(t, a, aiConn, owner, "about.name", api.CompanionFixConfidenceHigh)
	note, _ := third.Note.Get()
	assert.Equal(t, api.CompanionFixStatusTrial, third.Status, "the first one again: the owner took a newer one, they did not say no to it (%s)", note)
}

func TestPagesReadWithAFixTakenBackAreForgotten(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	fix := tried(t, a, aiConnFor(t), tenant)
	decideFix(t, a, owner, fix.Id, "apply", http.StatusOK)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {1, 0}}, fixes: fixReads(fix.Id, 1, 0, 0, false),
		samples: []map[string]any{aboutSample("worked", aboutPage(true, 5))}})
	kept := func() (n int) {
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM companion_heal_sample
			WHERE tenant_id = $1 AND kind = 'worked'`, tenant.ID).Scan(&n))
		return n
	}
	require.Equal(t, 2, kept())
	decideFix(t, a, owner, fix.Id, "undo", http.StatusOK)
	assert.Equal(t, 1, kept(), "what it read there may be wrong: only the page from before it is one to check the next fix on")
}

func TestTwoFixesTakenBackInAWeekPauseHealingOfTheRead(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	first := tried(t, a, aiConn, tenant)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 3}}, fixes: fixReads(first.Id, 0, 3, 0, false)})
	fixesWereDaysAgo(t, tenant.ID, 2)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 3}}})
	second := answeredFix(t, a, aiConn, owner, "about.name", api.CompanionFixConfidenceHigh)
	require.Equal(t, api.CompanionFixStatusTrial, second.Status, "two days later it tries again")
	reportHeal(t, a, recruiter, healed{fixes: fixReads(second.Id, 0, 3, 0, false)})
	why, _ := newestFix(t, a, owner).Reason.Get()
	assert.Contains(t, why, companion.ReasonPaused)
	a.modules.Companion.UseClock(func() time.Time { return time.Now().Add(26 * time.Hour) })
	require.NoError(t, a.modules.Companion.Heal(ctx, tenant.ID))
	assert.Equal(t, second.Id, newestFix(t, a, owner).Id, "no third one this week")
}
