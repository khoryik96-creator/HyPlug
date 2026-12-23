package app_test

import (
	"bytes"
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) cvAI(token string) api.JobadderCvAi {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/cv-check/ai", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderCvAi
	res.JSON(&out)
	return out
}

// An owner gives the paid AI some of the archive's CVs (1.254.13): told what
// they take and what is left, at most a quarter offered, never more than is
// left; the most recently active people first, within a budget kept in the
// database; the rest read by the free rules.
func TestAnOwnerGivesTheAIABudgetForSomeOfTheArchivesCVs(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/jobadder/cv-check/ai", tenant.Users[api.RoleRecruiter].Token, nil).Status)
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	person := func(id string) string { return archivePerson(t, tenant.ID, id) }

	offer := a.cvAI(owner)
	assert.True(t, offer.On)
	assert.Equal(t, 5, offer.People)
	assert.Equal(t, api.JobadderCvAiMeasuredText, offer.Measured)
	assert.EqualValues(t, 1_000_000, offer.LeftTokens)
	assert.Equal(t, 5, offer.OfferCvs, "never more than there are")
	assert.True(t, offer.PricePerCv.IsNull(), "no prices set")
	assert.True(t, offer.Budget.IsNull())
	assert.InDelta(t, 3_400, offer.TokensPerCv, 200, "a usual CV's, from the prompts")

	refused := a.request(http.MethodPost, "/v1/jobadder/cv-check/read", owner, map[string]any{"aiCvs": offer.MaxCvs + 1})
	require.Equal(t, http.StatusBadRequest, refused.Status, "%s", refused.Body)
	assert.Contains(t, string(refused.Body), "aiCvs")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM job WHERE tenant_id = $1 AND kind LIKE 'jobadder.cv%'`, tenant.ID), "nothing started")

	assert.Equal(t, api.JobadderCvReadQueued{Queued: 5, WithAi: 2}, a.readArchiveCVs(owner, map[string]any{"aiCvs": 2}))
	budget := int64(2*offer.TokensPerCv + offer.SpareTokens)
	offer = a.cvAI(owner)
	given := offer.Budget.MustGet()
	assert.Equal(t, [3]int{2, 0, 2}, [3]int{given.Cvs, given.Read, given.Waiting})
	assert.Equal(t, [2]int64{budget, 0}, [2]int64{given.Tokens, given.UsedTokens})
	assert.Equal(t, 1_000_000-budget-1_000, offer.LeftTokens, "promised to those two, and held by the one queued to be read")

	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE jobadder_cv_reading SET queued_at = now() - interval '8 days' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	assert.EqualValues(t, 1_000_000-1_000, a.cvAI(owner).LeftTokens, "readings that got stuck hold nothing up")

	// Dana and Arif, the most recently active, with the AI; the rest without.
	conn := aiConnFor(t)
	take := func(personID, runKey string, tokens int) bool {
		t.Helper()
		var ok bool
		require.NoError(t, conn.QueryRow(ctx, `SELECT jobadder_cv_ai_take($1, $2, $3, $4)`, tenant.ID, personID, runKey, tokens).Scan(&ok))
		return ok
	}
	job := answerCVRead(t, a, conn, person("63"), readProfile("Mei Tan", "mei.tan@example.test"), 0)
	assert.False(t, *job.UseAi)
	assert.False(t, take(person("63"), *job.RunKey, 100), "hers is not in the budget")
	run := adminText(t, `SELECT payload->>'runKey' FROM job WHERE payload->>'personId' = $1 AND kind = 'jobadder.cv_read'`, person("62"))
	require.True(t, take(person("62"), run, 9_000), "the worker takes the most it could use")
	assert.EqualValues(t, 9_000, a.cvAI(owner).Budget.MustGet().UsedTokens)
	job = answerCVRead(t, a, conn, person("62"), readProfile("Arif Rahman", "arif.rahman@example.test"), 2_500)
	assert.True(t, *job.UseAi)
	given = a.cvAI(owner).Budget.MustGet()
	assert.EqualValues(t, 2_500, given.UsedTokens, "what it did not use is put back")
	assert.Equal(t, 1, given.Waiting)
	assert.EqualValues(t, 2_500, a.usedThisMonth(owner))
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM jobadder_cv_reading WHERE tenant_id = $1 AND ai_budget_id IS NOT NULL AND person_id <> $2`,
		tenant.ID, person("62")))
	assert.NotContains(t, adminText(t, `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND action LIKE 'jobadder.cv%'`, tenant.ID), "Dana")
}

// What one CV takes is the company's own average once it has read enough,
// with its price; and with next to nothing left, none is offered or taken.
func TestTheArchivesAIOfferFollowsTheCompanysOwnUse(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	for i := range 20 {
		usedEarlier(t, tenant.ID, "cv_reading", "doc_made_up_"+string(rune('a'+i)), 4_000, 1_000, time.Now())
	}
	res := a.request(http.MethodPut, "/v1/ai-usage/settings", owner, map[string]any{"limitKind": "tokens", "limitTokens": 200_000, "limitMoney": nil,
		"currency": "MYR", "priceInputPerMillion": "10", "priceOutputPerMillion": "40", "warnPercent": 80, "version": 0})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	offer := a.cvAI(owner)
	assert.Equal(t, api.JobadderCvAiMeasuredCompany, offer.Measured)
	assert.Equal(t, 5_000, offer.TokensPerCv)
	assert.EqualValues(t, 100_000, offer.LeftTokens)
	assert.Zero(t, offer.OfferCvs, "a quarter of what is left covers none")
	assert.Equal(t, 5, offer.People)
	assert.Equal(t, 14, offer.MaxCvs, "what is left would")
	assert.Equal(t, api.CurrencyCode("MYR"), offer.Currency)
	assert.NotEmpty(t, offer.PricePerCv.MustGet())

	usedEarlier(t, tenant.ID, "assistant", "ask_made_up", 80_000, 0, time.Now())
	assert.Zero(t, a.cvAI(owner).MaxCvs)
	refused := a.request(http.MethodPost, "/v1/jobadder/cv-check/read", owner, map[string]any{"aiCvs": 1})
	assert.Equal(t, http.StatusBadRequest, refused.Status, "%s", refused.Body)
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 5}, a.readArchiveCVs(owner, map[string]any{}), "the free rules read them all")
}

// hp jobadder-read-cvs: no paid AI unless -ai says how many, and a dry run
// queues and promises nothing.
func TestTheReadCVsCommandUsesTheAIOnlyWhenTold(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	env := map[string]string{"HP_ENV": config.EnvTest, "HP_DATABASE_URL": testutil.Current.AppURL, "HP_AUTH_JWT_SECRET": testutil.JWTSecret,
		"HP_FILES_DIR": filesDir, "HP_FILES_URL_SECRET": "files-secret-for-tests-0123456789abcdef", "HP_INTERNAL_BASE_URL": "http://api.test",
		"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"}
	command := func(opts jobadder.ReadOptions) jobadder.ReadCounts {
		t.Helper()
		counts, _, err := app.ReadJobAdderCVs(ctx, func(k string) string { return env[k] }, &bytes.Buffer{}, tenant.ID, opts, 0)
		require.NoError(t, err)
		return counts
	}
	dry := command(jobadder.ReadOptions{DryRun: true, AICVs: 2})
	assert.Equal(t, [2]int{5, 2}, [2]int{dry.Queued, dry.WithAI})
	assert.Positive(t, dry.AITokens)
	assert.EqualValues(t, 1_000_000, dry.AILeft)
	assert.True(t, a.cvAI(owner).Budget.IsNull(), "a dry run promises nothing")
	assert.Equal(t, 0, command(jobadder.ReadOptions{}).WithAI)
	ai := newCountingAI(t, a, tenant.ID)
	ai.work()
	assert.Empty(t, ai.paid)

	// Read by the rules before: the AI can still be given some, and only those.
	again := command(jobadder.ReadOptions{AICVs: 2})
	assert.Equal(t, [3]int{2, 2, 3}, [3]int{again.Queued, again.WithAI, again.AlreadyRead})
	ai.work()
	assert.Equal(t, map[api.JobKind]int{api.JobKindJobadderCvRead: 2}, ai.paid)
}
