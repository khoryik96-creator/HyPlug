package app_test

// LinkedIn healing (1.264.0): a read that goes wrong without failing, and one
// that keeps going wrong with nothing HyPlug can do about it.

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// pageOf is a made-up page sample of a read, with the place it looks for.
func pageOf(read, place, kind string, extra int) map[string]any {
	s := aboutSample(kind, aboutPage(kind != "worked", extra))
	s["read"], s["keys"] = read, []string{place}
	if kind != "failed" {
		s["found"] = map[string][]int{place: {2}}
	}
	return s
}

func healDue(t *testing.T, tenantID string) (due bool) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT EXISTS (SELECT 1 FROM companion_heal_due() WHERE tenant_id = $1)`, tenantID).Scan(&due))
	return due
}

func TestAReadThatOnlyCopesIsHealedOnceAWeek(t *testing.T) {
	t.Parallel()
	for name, coped := range map[string][2]int{"rescued": {5, 0}, "unsure of what it read": {0, 5}} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t, matchingOn)
			tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
			owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
			const read, place = "company_about", "about.name"
			reportHeal(t, a, recruiter, healed{reads: map[string][2]int{read: {1, 0}}, samples: []map[string]any{pageOf(read, place, "worked", 1)}})
			assert.False(t, healDue(t, tenant.ID))
			reportHeal(t, a, recruiter, healed{reads: map[string][2]int{read: {5, 0}}, coped: map[string][2]int{read: coped},
				samples: []map[string]any{pageOf(read, place, "rescued", 2)}})
			assert.Empty(t, companionOverview(t, a, owner).Fixes, "one page may be an odd one")
			reportHeal(t, a, admin, healed{reads: map[string][2]int{read: {5, 0}}, coped: map[string][2]int{read: coped},
				samples: []map[string]any{pageOf(read, place, "rescued", 3)}})
			fix := newestFix(t, a, owner)
			assert.Equal(t, api.CompanionFixStatusSuggesting, fix.Status, "it never failed, and is asked for all the same")
			assert.Equal(t, api.CompanionFixOriginAuto, fix.Origin)
			assert.True(t, healDue(t, tenant.ID), "the hourly round sees it too")

			answerAIJob(t, a, aiConnFor(t), claimAIJobWhere(t, aiConnFor(t), "fixId", fix.Id), api.JobKindCompanionFixSuggested,
				fixAnswer(fix.Id, api.CompanionFixOutcomeNoSafeFix))
			fixesWereDaysAgo(t, tenant.ID, 3)
			require.NoError(t, a.modules.Companion.Heal(context.Background(), tenant.ID))
			assert.Equal(t, fix.Id, newestFix(t, a, owner).Id, "it still works: once a week is enough")
			fixesWereDaysAgo(t, tenant.ID, 5)
			require.NoError(t, a.modules.Companion.Heal(context.Background(), tenant.ID))
			assert.NotEqual(t, fix.Id, newestFix(t, a, owner).Id)
		})
	}
}

func TestPuttingAwayTheCardThatNoFixWasFoundIsNoRefusal(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	breakAbout(t, a, tenant, healVersion)
	none := newestFix(t, a, owner)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "fixId", none.Id), api.JobKindCompanionFixSuggested,
		fixAnswer(none.Id, api.CompanionFixOutcomeNoSafeFix))
	require.Equal(t, api.CompanionFixStatusNoFix, newestFix(t, a, owner).Status)
	require.Equal(t, api.CompanionFixStatusDismissed, decideFix(t, a, owner, none.Id, "dismiss", 200).Status)
	fixesWereDaysAgo(t, tenant.ID, 2)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"company_about": {0, 1}}})
	assert.NotEqual(t, none.Id, newestFix(t, a, owner).Id, "nobody said no to a fix: it looks again the next day, not in a week")
}

// The counts of today and yesterday beside the week's: a read that began to
// fail today is told apart from one slow page among many.
func TestTheOverviewSaysHowAReadWentLately(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"job_ad": {200, 0}}})
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE companion_read SET day = day - 3 WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	reportHeal(t, a, recruiter, healed{reads: map[string][2]int{"job_ad": {2, 30}}})
	reads := companionOverview(t, a, owner).Reads
	i := slices.IndexFunc(reads, func(r api.CompanionReadCount) bool { return r.Read == "job_ad" })
	require.GreaterOrEqual(t, i, 0)
	assert.Equal(t, []int{202, 30, 2, 30}, []int{reads[i].Worked, reads[i].Failed, reads[i].RecentWorked, reads[i].RecentFailed})
}

// The alert email counts every agency's fixes: these reads are no other test's.
func TestTheAlertEmailNamesAReadForAsLongAsItGoesWrongAndNoFixThatWasKept(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	keys := func() (out []string) {
		problems, err := a.modules.Companion.HealProblems(ctx)
		require.NoError(t, err)
		for _, p := range problems {
			if strings.HasSuffix(p.Key, "-experience") || strings.HasSuffix(p.Key, "-company_people") {
				out = append(out, p.Key)
			}
		}
		return out
	}
	fail := func(tenant testutil.Tenant, read, place string) api.CompanionFix {
		recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
		reportHeal(t, a, recruiter, healed{reads: map[string][2]int{read: {1, 0}}, samples: []map[string]any{pageOf(read, place, "worked", 1)}})
		reportHeal(t, a, recruiter, healed{reads: map[string][2]int{read: {0, 2}}, samples: []map[string]any{pageOf(read, place, "failed", 2)}})
		reportHeal(t, a, admin, healed{reads: map[string][2]int{read: {0, 1}}, samples: []map[string]any{pageOf(read, place, "failed", 3)}})
		return newestFix(t, a, tenant.Users[api.RoleOwner].Token)
	}

	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	none := fail(tenant, "experience", "experience.heading")
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "fixId", none.Id), api.JobKindCompanionFixSuggested,
		fixAnswer(none.Id, api.CompanionFixOutcomeNoSafeFix))
	assert.Equal(t, []string{"companion-fix-developer-experience"}, keys())
	setSelfHeal(t, a, owner, "off", 0, 200) // nothing newer is asked for
	fixesWereDaysAgo(t, tenant.ID, 3)
	assert.Equal(t, []string{"companion-fix-developer-experience"}, keys(), "three days on the read still fails: still a problem")
	decideFix(t, a, owner, none.Id, "dismiss", 200)
	assert.Equal(t, []string{"companion-fix-developer-experience"}, keys(), "putting the card away does not mend the read")
	reportHeal(t, a, owner, healed{reads: map[string][2]int{"experience": {40, 0}}})
	assert.Empty(t, keys(), "it reads again")

	kept := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner = kept.Users[api.RoleOwner].Token
	fail(kept, "company_people", "company.heading")
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE companion_fix SET status = 'applied', decided_by = 'system', decided_at = now(), reason = NULL
		WHERE tenant_id = $1`, kept.ID)
	require.NoError(t, err)
	assert.Equal(t, api.CompanionFixStatusApplied, newestFix(t, a, owner).Status)
	assert.Empty(t, keys(), "a fix HyPlug kept is good news, for the bell")
	assert.WithinDuration(t, time.Now(), newestFix(t, a, owner).AskedAt, time.Minute)
}
