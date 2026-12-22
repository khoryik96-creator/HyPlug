package app_test

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiproviders"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// What the AI worker says of failures that are not the key's.
const (
	providerBusy = "the AI provider is busy (rate limited or overloaded); try again in a minute"
	noSuchModel  = "the AI provider does not offer the model 'deepseek-typo': change it in Settings > AI provider"
)

// aiCompany is a company on a server with no AI of its own.
type aiCompany struct {
	t                *testing.T
	a                *testApp
	aiConn           *pgx.Conn
	tenant           testutil.Tenant
	owner, recruiter string
}

func newAICompany(t *testing.T) *aiCompany {
	t.Helper()
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	return &aiCompany{t: t, a: a, aiConn: aiConnFor(t), tenant: tenant,
		owner: tenant.Users[api.RoleOwner].Token, recruiter: tenant.Users[api.RoleRecruiter].Token}
}

// save saves a provider's model and key and returns the key as sealed.
func (c *aiCompany) save(provider, key string) string {
	c.t.Helper()
	res := c.a.request(http.MethodPut, "/v1/ai-providers/"+provider, c.owner, map[string]any{"model": "m-1", "apiKey": key})
	require.Equal(c.t, http.StatusOK, res.Status, "%s", res.Body)
	return savedSealed(c.t, c.tenant.ID, provider)
}

// check presses Check.
func (c *aiCompany) check(provider string) {
	c.t.Helper()
	require.Equal(c.t, http.StatusAccepted, c.a.request(http.MethodPost, "/v1/ai-providers/"+provider+"/check", c.owner, nil).Status)
}

// answered plays the AI worker answering a check: failure "" passes it.
func (c *aiCompany) answered(provider, sealed, failure string) {
	c.t.Helper()
	job := claimCheck(c.t, c.aiConn, sealed)
	var asked api.AiProviderCheckJob
	require.NoError(c.t, json.Unmarshal(job.Payload, &asked))
	r := api.AiProviderCheckedJob{Provider: api.AiProviderName(provider), SealedKey: sealed, Ok: failure == "",
		Message: nullable.NewNullNullable[string](), CheckId: asked.CheckId}
	if failure != "" {
		r.Message = nullable.NewNullableWithValue(failure)
	}
	answerAIJob(c.t, c.a, c.aiConn, job, api.JobKindAiproviderChecked, r)
}

// inUse asserts which provider the company uses, and what its check says.
func (c *aiCompany) inUse(want api.AiProviderChoice, provider string, check api.AiProviderCheckStatus, why string) {
	c.t.Helper()
	st := c.a.aiProviders(c.owner)
	assert.Equal(c.t, want, st.Active, why)
	assert.Equal(c.t, check, entryOf(st, api.AiProviderName(provider)).Check.MustGet().Status, why)
}

func (c *aiCompany) status() api.AiStatus {
	c.t.Helper()
	var s api.AiStatus
	c.a.request(http.MethodGet, "/v1/ai-status", c.recruiter, nil).JSON(&s)
	return s
}

// A new key whose first check only met a busy provider (or a model it does
// not offer) may well be right: the company stays on it, as the AI works
// once the provider answers, and a check that passes shows it.
func TestAFailureThatIsNotTheKeysSwitchesNothing(t *testing.T) {
	t.Parallel()
	c := newAICompany(t)
	key := c.save("deepseek", "sk-test-0000aaaa1111bbbb")
	c.answered("deepseek", key, providerBusy)
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusFailed, "busy: the key may well work")
	assert.True(t, c.a.assistantOn(c.recruiter))
	assert.False(t, c.status().Down, "one busy moment is no outage: the AI jobs tell")

	c.check("deepseek")
	c.answered("deepseek", key, noSuchModel)
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusFailed, "the model is put right, not the choice")
	assert.Equal(t, noSuchModel, c.status().Message.MustGet(), "it will not pass by itself: everyone is told")

	c.check("deepseek")
	c.answered("deepseek", key, "")
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusOk, "it works")
	assert.False(t, c.status().Down)

	// In use and working: a check that meets a busy moment puts up no notice.
	c.check("deepseek")
	c.answered("deepseek", key, providerBusy)
	assert.False(t, c.status().Down)
}

// A company left with no AI by a refused key starts using a provider once
// its check passes (the badge never says "Working" of a provider nobody
// uses because of a refusal), unless it switched its AI off itself.
func TestACheckThatPassesSwitchesOnACompanyWithNoAI(t *testing.T) {
	t.Parallel()
	c := newAICompany(t)
	key := c.save("deepseek", "sk-test-0000aaaa1111bbbb")
	c.answered("deepseek", key, keyRefused)
	c.inUse(api.AiProviderChoiceServer, "deepseek", api.AiProviderCheckStatusFailed, "refused: no AI again")

	c.check("deepseek") // the key was switched back on at the provider, say
	c.answered("deepseek", key, "")
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusOk, "it works: in use")
	assert.True(t, c.a.assistantOn(c.recruiter))
	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT changes::text FROM audit_log
		WHERE tenant_id = $1 AND action = 'aiprovider.chosen' ORDER BY created_at DESC, id DESC LIMIT 1`, c.tenant.ID).Scan(&changes))
	assert.JSONEq(t, `{"provider": {"from": "server", "to": "deepseek"}, "automatic": true,
		"reason": "check passed, and no AI was in use"}`, changes)
	c.check("deepseek")
	c.answered("deepseek", key, keyRefused)
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusFailed, "it has worked: the company decides")

	require.Equal(t, http.StatusOK, c.a.request(http.MethodPut, "/v1/ai-providers", c.owner, map[string]any{"provider": "off"}).Status)
	c.check("deepseek")
	c.answered("deepseek", key, "")
	c.inUse(api.AiProviderChoiceOff, "deepseek", api.AiProviderCheckStatusOk, "the company switched its AI off itself")
}

// A wrong DeepSeek key, then a working Qwen one saved before the first
// check came back: the company ends up on Qwen, whichever answers first.
func TestAWorkingProviderTakesOverFromARefusedOne(t *testing.T) {
	t.Parallel()
	for name, refusedFirst := range map[string]bool{"refused first": true, "working first": false} {
		c := newAICompany(t)
		deepseek, qwen := c.save("deepseek", "sk-test-0000aaaa1111bbbb"), c.save("qwen", "sk-test-2222aaaa3333bbbb")
		if refusedFirst {
			c.answered("deepseek", deepseek, keyRefused)
			c.inUse(api.AiProviderChoiceServer, "qwen", api.AiProviderCheckStatusQueued, name)
			c.answered("qwen", qwen, "")
		} else {
			c.answered("qwen", qwen, "")
			c.inUse(api.AiProviderChoiceDeepseek, "qwen", api.AiProviderCheckStatusOk, name+": DeepSeek's check still runs")
			c.answered("deepseek", deepseek, keyRefused)
		}
		c.inUse(api.AiProviderChoiceQwen, "qwen", api.AiProviderCheckStatusOk, name)
		assert.False(t, c.status().Down, name)
	}
}

// A key saved while paid AI was paused is never checked, but used once paid
// AI is back: having answered, it stays in use when a check much later finds
// it refused, as any key that has worked does.
func TestAProviderThatHasAnsweredIsNotSwitchedAway(t *testing.T) {
	t.Parallel()
	c := newAICompany(t)
	key := c.save("claude", "sk-ant-api03-synthetic-0000aaaa")
	paused := true
	answerAIJob(t, c.a, c.aiConn, claimCheck(t, c.aiConn, key), api.JobKindAiproviderChecked, api.AiProviderCheckedJob{
		Provider: "claude", SealedKey: key, Paused: &paused, Message: nullable.NewNullableWithValue("paid AI is paused"),
	})
	c.inUse(api.AiProviderChoiceClaude, "claude", api.AiProviderCheckStatusPaused, "not checked: the key may well work")

	// An AI job's call to Claude is answered.
	require.NoError(t, database.InTx(context.Background(), c.a.deps.Pool, authz.System(c.tenant.ID), func(tx pgx.Tx) error {
		_, err := jobqueue.Enqueue(context.Background(), tx, c.tenant.ID, api.JobKindAiproviderReported, api.AiProviderReportedJob{
			Provider: "claude", Ok: true, Error: nullable.NewNullNullable[string](), At: time.Now(),
		})
		return err
	}))
	runCoreJobsUntilIdle(t, c.a, c.tenant.ID)

	c.check("claude")
	c.answered("claude", key, keyRefused)
	c.inUse(api.AiProviderChoiceClaude, "claude", api.AiProviderCheckStatusFailed, "in use for weeks: the company decides")
	assert.True(t, c.status().Down, "and everyone is told")
}

// An API key pasted into the Model box is refused in words that do not
// repeat it, before it is saved: a model is shown to managers, audited, and
// quoted to everyone when the provider does not offer it.
func TestAKeyInTheModelBoxIsNeverSaved(t *testing.T) {
	t.Parallel()
	c := newAICompany(t)
	sealed := c.save("qwen", "sk-test-0000aaaa1111bbbb")
	for _, model := range []string{
		"sk-test0123456789abcdef0123456789ab",
		"qwen-plussk-0123456789abcdef0123456789abcdef", // pasted behind the name there
		"sk-proj-made-up-test-key-0000aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff6666gggg7777_hhhh8888iiii9999jjjj",
	} {
		res := c.a.request(http.MethodPut, "/v1/ai-providers/qwen", c.owner, map[string]any{"model": model})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.NotContains(t, string(res.Body), model)
	}
	st := entryOf(c.a.aiProviders(c.owner), "qwen")
	assert.Equal(t, "m-1", st.Model.MustGet())
	assert.Equal(t, sealed, savedSealed(t, c.tenant.ID, "qwen"))
	assert.Zero(t, countRows(t, `SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND changes::text LIKE '%sk-%'`, c.tenant.ID))
}

// Another person saves a new key at the very moment Check is pressed, or the
// model alone is saved: both go by the key saved last. Before, Check asked
// about the replaced key and neither check counted (the card said
// "Checking…" for good), and a save of the model put the old key back.
func TestAKeySavedAtTheSameMomentIsTheOneUsed(t *testing.T) {
	t.Parallel()
	ctx, admin := context.Background(), testutil.Current.Admin
	c := newAICompany(t)
	// meanwhile saves a new key as Save does, not yet committed, and commits
	// it once the request waits for it.
	meanwhile := func(key, method, path string, body any) (string, *response) {
		t.Helper()
		sealed, err := aiproviders.Seal(rand.Reader, []byte(aiKeysSecret), "deepseek", key)
		require.NoError(t, err)
		saving, err := admin.Begin(ctx)
		require.NoError(t, err)
		defer func() { _ = saving.Rollback(context.Background()) }()
		var pid int
		require.NoError(t, saving.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
		_, err = saving.Exec(ctx, `UPDATE ai_provider SET sealed_key = $2, check_status = 'queued', check_id = 'chk_theirs'
			WHERE tenant_id = $1 AND provider = 'deepseek'`, c.tenant.ID, sealed)
		require.NoError(t, err)
		done := make(chan *response, 1)
		go func() { done <- c.a.request(method, path, c.owner, body) }()
		require.Eventually(t, func() bool {
			var waiting int
			_ = admin.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))`, pid).Scan(&waiting)
			return waiting > 0
		}, 10*time.Second, 10*time.Millisecond, "the request waits for the save")
		require.NoError(t, saving.Commit(ctx))
		return sealed, <-done
	}

	c.save("deepseek", "sk-test-0000aaaa1111bbbb")
	second, res := meanwhile("sk-test-2222aaaa3333bbbb", http.MethodPost, "/v1/ai-providers/deepseek/check", nil)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	c.answered("deepseek", second, "")
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusOk, "the check of the key saved now counts")

	third, res := meanwhile("sk-test-4444aaaa5555bbbb", http.MethodPut, "/v1/ai-providers/deepseek", map[string]any{"model": "m-2"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, third, savedSealed(t, c.tenant.ID, "deepseek"), "a save of the model keeps the newer key")
	c.answered("deepseek", third, "")
	c.inUse(api.AiProviderChoiceDeepseek, "deepseek", api.AiProviderCheckStatusOk, "and it is the one checked")
}
