package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The bell for job ads (1.121.0): whoever asked for an ad's blind version is
// told when the AI has written it, or why it could not; an ad on the careers
// page is told to whoever published it and the job's owner. Nobody else is,
// and those who turned the kind off are not.

func (a *testApp) bellOf(t *testing.T, token string, kind api.NotificationKind) []api.Notification {
	t.Helper()
	var out api.NotificationList
	res := a.request(http.MethodGet, "/v1/notifications", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&out)
	return kindsOf(out, kind)
}

func TestTheBellSaysWhenAnAdsBlindVersionIsWrittenOrNot(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	company := a.createCompany(token, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Hub Manager"})
	ad := a.adRequest(http.MethodPost, "/v1/jobs/"+job.Id+"/ads", token,
		map[string]any{"title": "Hub Manager", "description": longAd, "publishWhenBlind": false}, http.StatusCreated)

	// The AI's rewrite of a new ad starts on its own, asked for by whoever wrote the ad.
	var runs api.BlindRewriteList
	a.request(http.MethodGet, "/v1/job-ads/"+ad.Id+"/blind-rewrites", token, nil).JSON(&runs)
	require.Len(t, runs.Items, 1)
	assert.Empty(t, a.bellOf(t, token, api.NotificationKindBlindAd), "not while it is being written")
	jd := api.BlindJd{JobTitle: "Hub Manager", AboutClient: "A regional logistics group.", AboutRole: "Lead a busy hub.",
		TechStack: []string{"SAP"}, Responsibilities: []string{"Run the hub."}, Requirements: []string{"Lead a team."},
		NiceToHave: []string{}, WhyJoin: []string{}, AltTitles: []string{}}
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "rewriteId", runs.Items[0].Id), api.JobKindJdBlinded, rewriteAnswer(runs.Items[0].Id, &jd, ""))

	ready := a.bellOf(t, token, api.NotificationKindBlindAd)
	require.Len(t, ready, 1)
	assert.Equal(t, "Blind ad ready: Hub Manager", ready[0].Title)
	assert.Equal(t, "#/jobs/"+job.Id+"?tab=ads&ad="+ad.Id, ready[0].Href, "the job's ads, that ad open")
	assert.Empty(t, a.bellOf(t, other, api.NotificationKindBlindAd), "only whoever asked for it")

	// Asked for again, by the owner this time; the AI could not.
	var again api.BlindRewrite
	res := a.request(http.MethodPost, "/v1/job-ads/"+ad.Id+"/blind-rewrites", other, map[string]any{"tone": "concise", "strength": "low"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	res.JSON(&again)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "rewriteId", again.Id), api.JobKindJdBlinded, rewriteAnswer(again.Id, nil, "The AI's answer still named the client."))
	failed := a.bellOf(t, other, api.NotificationKindBlindAd)
	require.Len(t, failed, 1)
	assert.Equal(t, "Blind ad not written: Hub Manager", failed[0].Title)
	assert.Contains(t, failed[0].Detail, "The AI's answer still named the client.", "why")

	// Turned off: not told.
	res = a.request(http.MethodPut, "/v1/notifications/settings", other, map[string]any{"morningEmail": false, "mutedKinds": []string{"blind_ad"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, a.bellOf(t, other, api.NotificationKindBlindAd))
}

func TestTheBellSaysWhenAnAdIsPublishedToItsPublisherAndTheJobsOwner(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner, api.RoleViewer)
	owner, publisher, viewer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleViewer].Token
	company := a.createCompany(owner, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(owner, map[string]any{"companyId": company.Id, "title": "Finance Manager"}) // its owner: who made it
	ad := a.adRequest(http.MethodPost, "/v1/jobs/"+job.Id+"/ads", owner, map[string]any{"title": "Finance Manager", "description": "Lead the finance team."}, http.StatusCreated)
	assert.Empty(t, a.bellOf(t, owner, api.NotificationKindAdPublished), "a draft is on no careers page")

	ad = a.adRequest(http.MethodPatch, "/v1/job-ads/"+ad.Id, publisher, map[string]any{"version": ad.Version, "status": "published"}, http.StatusOK)
	for _, token := range []string{owner, publisher} {
		got := a.bellOf(t, token, api.NotificationKindAdPublished)
		require.Len(t, got, 1)
		assert.Equal(t, "Ad published: Finance Manager", got[0].Title)
		assert.True(t, strings.HasPrefix(got[0].Detail, "On your careers page"), got[0].Detail)
		assert.Equal(t, "#/jobs/"+job.Id+"?tab=ads&ad="+ad.Id, got[0].Href)
	}
	assert.Empty(t, a.bellOf(t, viewer, api.NotificationKindAdPublished), "neither its publisher nor the job's owner")

	// Taken down: no longer said.
	a.adRequest(http.MethodPatch, "/v1/job-ads/"+ad.Id, publisher, map[string]any{"version": ad.Version, "status": "draft"}, http.StatusOK)
	assert.Empty(t, a.bellOf(t, publisher, api.NotificationKindAdPublished))
	assert.Empty(t, a.bellOf(t, owner, api.NotificationKindAdPublished))
}
