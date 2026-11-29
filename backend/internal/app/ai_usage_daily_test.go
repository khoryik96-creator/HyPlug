package app_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// From the review of 1.62.0: a feature's own limit had every feature's work
// in progress taken off it (1,000 tokens each), so the assistant answering
// held CV reading back. Only the feature's own work in progress counts
// against its own limit.
func TestAFeaturesOwnLimitIsHeldOnlyByItsOwnWork(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	body := tokenLimit(nil, 0)
	body["featureTokens"] = map[string]any{"cv_reading": 1500}
	res := a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	for _, name := range []string{"Aina", "Bala", "Chen"} { // three answers in progress: 3,000 held
		c := a.createCandidate(token, map[string]any{"firstName": name})
		require.Equal(t, http.StatusAccepted, a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "summary"}).Status)
	}
	_, _, payload := readCV(t, a, aiConn, token, "SITI AISYAH")
	assert.True(t, *payload.UseAi, "CV reading's own 1,500 is untouched by the assistant's work")
}

// From the owner's post-migration report (P1): besides the month's limit, a
// company caps the AI a day (all features together) and gives a feature its
// own monthly limit; whichever is reached first stops new AI work.
func TestADailyLimitAndAFeaturesOwnLimit(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance) // a month's allowance far above these limits
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token

	body := tokenLimit(nil, 0)
	body["dailyTokens"] = 5000
	body["featureTokens"] = map[string]any{"cv_reading": 1000}
	res := a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var saved api.AiUsageSettings
	res.JSON(&saved)
	assert.Equal(t, int64(5000), saved.DailyTokens.MustGet())
	assert.Equal(t, map[string]int64{"cv_reading": 1000}, saved.FeatureTokens)

	// CV reading used its 1,000 this month: CVs are read by the rules alone,
	// while the assistant (no limit of its own) carries on.
	usedEarlier(t, tenant.ID, "cv_reading", "cv_earlier", 800, 200, time.Now())
	_, _, payload := readCV(t, a, aiConn, token, "SITI AISYAH")
	assert.False(t, *payload.UseAi, "CV reading's own limit is reached")
	c := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	summary := map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "summary"}
	assert.Equal(t, http.StatusAccepted, a.ask(token, summary).Status, "the assistant has its share")

	// Today's 5,000 used, all features together: the assistant stops too.
	usedEarlier(t, tenant.ID, "assistant", "ask_earlier", 3000, 1000, time.Now())
	res = a.ask(token, summary)
	assert.Equal(t, http.StatusTooManyRequests, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeASSISTANTLIMITREACHED, res.Error().Error.Code)

	// A save without them keeps them; null and {} take them off.
	res = a.request(http.MethodPut, "/v1/ai-usage/settings", owner, tokenLimit(nil, saved.Version))
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&saved)
	assert.Equal(t, int64(5000), saved.DailyTokens.MustGet(), "kept")
	assert.Equal(t, map[string]int64{"cv_reading": 1000}, saved.FeatureTokens, "kept")
	body = tokenLimit(nil, saved.Version)
	body["dailyTokens"], body["featureTokens"] = nil, map[string]any{}
	res = a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	saved = api.AiUsageSettings{} // decoding into a map adds to it
	res.JSON(&saved)
	assert.True(t, saved.DailyTokens.IsNull())
	assert.Empty(t, saved.FeatureTokens)
	assert.Equal(t, http.StatusAccepted, a.ask(token, summary).Status, "no daily limit any more")

	// The assistant's own limit holds back asking it, not its emails; the
	// emails' own limit holds back emails, not asking.
	email := func() *response {
		return a.request(http.MethodPost, "/v1/assistant/email-drafts", token, map[string]any{
			"mode": "write", "recipient": "candidate", "instruction": "Invite ⟦NAME⟧ to interview.",
		})
	}
	setFeature := func(limits map[string]any) {
		res := a.request(http.MethodGet, "/v1/ai-usage/settings", owner, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		saved = api.AiUsageSettings{}
		res.JSON(&saved)
		body := tokenLimit(nil, saved.Version)
		body["featureTokens"] = limits
		res = a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	setFeature(map[string]any{"assistant": 4000}) // used 4,000 above
	res = a.ask(token, summary)
	assert.Equal(t, http.StatusTooManyRequests, res.Status, "the assistant's own limit: %s", res.Body)
	assert.Equal(t, http.StatusAccepted, email().Status, "emails have no limit of their own")
	usedEarlier(t, tenant.ID, "assistant_email", "email_earlier", 900, 100, time.Now())
	setFeature(map[string]any{"assistant_email": 1000})
	assert.Equal(t, http.StatusAccepted, a.ask(token, summary).Status, "asking has no limit of its own now")
	assert.Equal(t, http.StatusTooManyRequests, email().Status, "the emails' own limit")
	res = a.request(http.MethodGet, "/v1/ai-usage/settings", owner, nil)
	saved = api.AiUsageSettings{}
	res.JSON(&saved)
	body = tokenLimit(nil, saved.Version)
	body["dailyTokens"], body["featureTokens"] = nil, map[string]any{}

	// From the review of 1.62.0: the notice across the app said only when the
	// month's limit was reached. The status (and the bell) say when today's
	// limit, or a feature's own, is.
	body = tokenLimit(nil, saved.Version)
	body["dailyTokens"], body["featureTokens"] = 1, map[string]any{"cv_reading": 1000}
	res = a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	saved = api.AiUsageSettings{}
	res.JSON(&saved)
	var st api.AiUsageStatus
	res = a.request(http.MethodGet, "/v1/ai-usage/status", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&st)
	assert.False(t, st.Reached, "the month's limit is far off")
	assert.True(t, st.DailyReached)
	assert.Equal(t, []api.AiFeature{api.AiFeatureCvReading}, st.FeaturesReached)
	assert.True(t, st.DayResetsAt.After(time.Now()) && st.DayResetsAt.Before(time.Now().Add(25*time.Hour)), "tomorrow")
	var titles []string
	for _, it := range a.aiLimitItems(owner) {
		titles = append(titles, it.Title)
	}
	assert.Contains(t, titles, "Today's AI limit reached: AI features are paused until tomorrow")
	assert.Contains(t, strings.Join(titles, "|"), "CV reading used its own AI limit: it is paused until")
	body = tokenLimit(nil, saved.Version)
	body["dailyTokens"], body["featureTokens"] = nil, map[string]any{}

	// What is not a feature, or not a limit, is refused.
	body["featureTokens"] = map[string]any{"coffee": 10}
	body["version"] = saved.Version
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body).Status)
}
