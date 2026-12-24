package app_test

// LinkedIn healing (1.264.0) while companions of more than one version are in
// use (Google's review of an update takes hours to days), and on LinkedIn's
// ordinary pages: only what LinkedIn changed is called a change.

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const olderVersion = "1.25.4" // reads a company's About page by its own code alone

// failsOn has a read fail three times on two people's pages, seen by a companion of this version.
func failsOn(t *testing.T, a *testApp, tenant testutil.Tenant, version, read, place string, extra int) {
	t.Helper()
	reportHeal(t, a, tenant.Users[api.RoleRecruiter].Token, healed{version: version, reads: map[string][2]int{read: {0, 2}},
		samples: []map[string]any{pageOf(read, place, "failed", extra)}})
	reportHeal(t, a, tenant.Users[api.RoleAdmin].Token, healed{version: version, reads: map[string][2]int{read: {0, 1}},
		samples: []map[string]any{pageOf(read, place, "failed", extra+1)}})
}

func reasonOf(f api.CompanionFix) string { why, _ := f.Reason.Get(); return why }

func TestAnOlderCompanionThatReadsAPageItsOwnWayIsNoChangeOfLinkedInsAndHoldsNoNewerOneBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	failsOn(t, a, tenant, olderVersion, "company_about", "access.captcha", 2)
	assert.Empty(t, companionOverview(t, a, owner).Fixes, "nothing HyPlug has would change how it reads: not asked for")
	assert.Empty(t, a.bellOf(t, owner, api.NotificationKindLinkedinFix))

	res := a.request(http.MethodPost, "/v1/companion/fixes", owner, map[string]any{"read": "company_about", "companionVersion": olderVersion})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	asked := newestFix(t, a, owner)
	assert.Equal(t, api.CompanionFixStatusNoFix, asked.Status)
	assert.Equal(t, companion.ReasonCompanion, reasonOf(asked), "an owner who asks is told what helps")

	reportHeal(t, a, owner, healed{reads: map[string][2]int{"company_about": {0, 3}}, samples: []map[string]any{aboutSample("failed", aboutPage(true, 8))}})
	require.Equal(t, asked.Id, newestFix(t, a, owner).Id, "one page of the newer companion's: the older one's say nothing of it")
	failsOn(t, a, tenant, healVersion, "company_about", "about.name", 9)
	fix := newestFix(t, a, owner)
	assert.Equal(t, healVersion, fix.CompanionVersion, "the newer one fails too: that is a change")
	assert.Equal(t, api.CompanionFixStatusSuggesting, fix.Status)
}

func TestAPageOnlyAnOlderCompanionCannotReadNeedsThatOneUpdatedNotADeveloper(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	const read, place = "company_search", "company.cardName" // no other test's: the alert email counts every agency's
	alerted := func() bool {
		problems, err := a.modules.Companion.HealProblems(context.Background())
		require.NoError(t, err)
		return slices.ContainsFunc(problems, func(p alerts.Problem) bool { return p.Key == "companion-fix-developer-"+read })
	}
	nothingMissing := func() api.CompanionFix {
		fix := newestFix(t, a, owner)
		answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "fixId", fix.Id), api.JobKindCompanionFixSuggested,
			fixAnswer(fix.Id, api.CompanionFixOutcomeNothingMissing))
		return newestFix(t, a, owner)
	}
	failsOn(t, a, tenant, olderVersion, read, place, 2)
	older := nothingMissing()
	assert.Equal(t, api.CompanionFixStatusNoFix, older.Status)
	assert.Equal(t, companion.ReasonCompanion, reasonOf(older), "the values HyPlug has find every place on it")
	assert.Empty(t, a.bellOf(t, owner, api.NotificationKindLinkedinFix))
	assert.False(t, alerted())
	decideFix(t, a, owner, older.Id, "dismiss", http.StatusOK)
	assert.False(t, alerted(), "nor once its card is put away")

	failsOn(t, a, tenant, healVersion, read, place, 5)
	newer := newestFix(t, a, owner)
	require.Equal(t, api.CompanionFixStatusSuggesting, newer.Status, "the same day: the older one's ask came to nothing for it only")
	newer = nothingMissing()
	assert.Equal(t, companion.ReasonNothingMissing, reasonOf(newer), "the newest companion has those values: its code needs changing")
	bell := a.bellOf(t, owner, api.NotificationKindLinkedinFix)
	require.Len(t, bell, 1)
	assert.Equal(t, companion.ReasonNothingMissing, bell[0].Detail)
	assert.True(t, alerted())
}

func TestACompanyThatFilledInNothingButItsNameIsNoChangeOfLinkedIns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	page := func(extra int, lines ...string) map[string]any {
		nodes := aboutPage(false, extra)
		for _, l := range lines {
			nodes = append(nodes, map[string]any{"tag": "p", "depth": 1, "text": l})
		}
		s := aboutSample("failed", nodes)
		s["keys"], s["found"] = []string{"about.name", "about.facts", "about.overview"}, map[string][]int{"about.name": {2}}
		return s
	}
	fails := func(role api.Role, sample map[string]any) {
		reportHeal(t, a, tenant.Users[role].Token, healed{reads: map[string][2]int{"company_about": {0, 2}}, samples: []map[string]any{sample}})
	}
	fails(api.RoleRecruiter, page(1))
	fails(api.RoleAdmin, page(2))
	fails(api.RoleRecruiter, page(3))
	assert.Empty(t, companionOverview(t, a, owner).Fixes, "three companies with a name and no industry, size or website")
	assert.Empty(t, a.bellOf(t, owner, api.NotificationKindLinkedinFix))
	res := a.request(http.MethodGet, "/v1/companion/samples/company_about?companionVersion="+healVersion, owner, nil)
	assert.Equal(t, http.StatusOK, res.Status, "the page can still be looked at")

	fails(api.RoleRecruiter, page(4, "Company size", "0·3 employees"))
	fails(api.RoleAdmin, page(5, "Industry: Aa·5 Aa·14"))
	assert.Equal(t, api.CompanionFixStatusSuggesting, newestFix(t, a, owner).Status, "the facts are there and were not read: LinkedIn changed them")
}

// A report and an owner's decision both take a page and a fix: never each
// waiting for the other (one of them was answered 500).
func TestAReportAndAnUndoAtTheSameMomentBothGoThrough(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	fix := tried(t, a, aiConnFor(t), tenant)
	decideFix(t, a, owner, fix.Id, "apply", http.StatusOK)
	report := map[string]any{"companionVersion": healVersion, "reads": []map[string]any{{"read": "company_about", "worked": 1, "failed": 0}},
		"samples": []map[string]any{aboutSample("worked", aboutPage(true, 5))}, "fixes": fixReads(fix.Id, 1, 0, 0, false)}
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/companion/reads", recruiter, report).Status)

	held, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = held.Rollback(ctx) }()
	var holder int
	require.NoError(t, held.QueryRow(ctx, `SELECT pg_backend_pid() FROM companion_fix WHERE id = $1 FOR UPDATE`, fix.Id).Scan(&holder))
	waitsOn := func(pid int) (waiting int) {
		require.Eventually(t, func() bool {
			return testutil.Current.Admin.QueryRow(ctx, `SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)) LIMIT 1`, pid).Scan(&waiting) == nil
		}, 30*time.Second, 20*time.Millisecond)
		return waiting
	}
	undone, reported := make(chan int, 1), make(chan int, 1)
	go func() {
		undone <- a.request(http.MethodPost, "/v1/companion/fixes/"+fix.Id+"/decision", owner, map[string]any{"decision": "undo"}).Status
	}()
	undoing := waitsOn(holder)
	go func() { reported <- a.request(http.MethodPost, "/v1/companion/reads", recruiter, report).Status }()
	waitsOn(undoing)
	require.NoError(t, held.Rollback(ctx))
	assert.Equal(t, http.StatusOK, <-undone)
	assert.Equal(t, http.StatusNoContent, <-reported)
}
