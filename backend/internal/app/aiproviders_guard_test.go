package app_test

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiproviders"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// keyRefused is what the AI worker says when a provider refuses a company's
// key (providers.KEY_REFUSED).
const keyRefused = "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)"

func checkRuns(t *testing.T, tenantID string) int {
	t.Helper()
	return countRows(t, `SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'aiprovider.check'`, tenantID)
}

// The owner asked whether a key "can be random digits": no. A key no
// provider issues is refused when it is saved, saying whose keys look how
// and where to copy one; nothing is saved, switched or asked of the AI.
func TestAKeyNoProviderIssuesIsRefusedWhenSaved(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret}) // the server has no AI of its own
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token

	for _, c := range []struct{ provider, key, says string }{
		{"deepseek", "12345678", "This doesn't look like a DeepSeek API key: they start with sk-. Copy it again from platform.deepseek.com > API keys."},
		{"deepseek", "1234", "they start with sk-"}, // shorter than the contract used to allow: still the plain words
		{"claude", "sk-0123456789abcdef0123456789abcdef", "This doesn't look like a Claude API key: they start with sk-ant-."},
		{"qwen", "sk-12345", "This is too short to be a Qwen API key."},
		{"openai", "sk-ant-api03-synthetic-0000aaaa", "This is a Claude API key: save it under Claude"},
	} {
		res := a.request(http.MethodPut, "/v1/ai-providers/"+c.provider, owner, map[string]any{"model": "some-model", "apiKey": c.key})
		require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s %q: %s", c.provider, c.key, res.Body)
		e := res.Error().Error
		assert.Equal(t, api.ErrorCodeAIPROVIDERKEYFORMAT, e.Code)
		assert.Contains(t, e.Message, c.says)
		assert.NotContains(t, string(res.Body), c.key, "the key is never sent back")
	}
	st := a.aiProviders(owner)
	assert.Equal(t, api.AiProviderChoiceServer, st.Active, "not switched to a key that cannot work")
	for _, p := range st.Providers {
		assert.True(t, p.KeyHint.IsNull(), "nothing saved for %s", p.Provider)
	}
	assert.Zero(t, checkRuns(t, tenant.ID), "no AI asked")
	assert.Zero(t, countRows(t, `SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action LIKE 'aiprovider.%'`, tenant.ID))

	res := a.request(http.MethodPut, "/v1/ai-providers/deepseek", owner, map[string]any{"model": "deepseek-v4-flash", "apiKey": " sk-0123456789abcdef0123456789abcdef "})
	require.Equal(t, http.StatusOK, res.Status, "a key shaped as DeepSeek's is saved: %s", res.Body)
	res.JSON(&st)
	assert.Equal(t, "…cdef", entryOf(st, "deepseek").KeyHint.MustGet())
	assert.Equal(t, 1, checkRuns(t, tenant.ID), "and checked")

	// A key saved before these rules is kept, not judged again, when only the model changes.
	old, err := aiproviders.Seal(rand.Reader, []byte(aiKeysSecret), "deepseek", "12345678")
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(context.Background(),
		`UPDATE ai_provider SET sealed_key = $2, key_hint = '…5678' WHERE tenant_id = $1 AND provider = 'deepseek'`, tenant.ID, old)
	require.NoError(t, err)
	res = a.request(http.MethodPut, "/v1/ai-providers/deepseek", owner, map[string]any{"model": "deepseek-v4-pro"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, old, savedSealed(t, tenant.ID, "deepseek"))
}

// A provider whose latest check failed cannot be chosen until a check
// passes; one still being checked, or not checked while paid AI is paused,
// can.
func TestAProviderWhoseCheckFailedCannotBeChosen(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	choose := func(provider string) *response {
		t.Helper()
		return a.request(http.MethodPut, "/v1/ai-providers", owner, map[string]any{"provider": provider})
	}
	require.Equal(t, http.StatusOK, choose("off").Status, "chose none: nothing switches by itself")

	for _, p := range []string{"deepseek", "qwen"} {
		res := a.request(http.MethodPut, "/v1/ai-providers/"+p, owner, map[string]any{"model": "m-1", "apiKey": "sk-test-0000aaaa1111bbbb"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	assert.Equal(t, api.AiProviderChoiceOff, a.aiProviders(owner).Active)
	require.Equal(t, http.StatusOK, choose("deepseek").Status, "still being checked: may be chosen")
	require.Equal(t, http.StatusOK, choose("off").Status)

	deepseek, qwen := savedSealed(t, tenant.ID, "deepseek"), savedSealed(t, tenant.ID, "qwen")
	answerAIJob(t, a, aiConn, claimCheck(t, aiConn, deepseek), api.JobKindAiproviderChecked, api.AiProviderCheckedJob{
		Provider: "deepseek", SealedKey: deepseek, Ok: false, Message: nullable.NewNullableWithValue(keyRefused),
	})
	paused := true
	answerAIJob(t, a, aiConn, claimCheck(t, aiConn, qwen), api.JobKindAiproviderChecked, api.AiProviderCheckedJob{
		Provider: "qwen", SealedKey: qwen, Ok: false, Paused: &paused, Message: nullable.NewNullableWithValue("paid AI is paused"),
	})

	res := choose("deepseek")
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeAIPROVIDERCHECKFAILED, res.Error().Error.Code)
	assert.Equal(t, "DeepSeek refused this key when it was checked, so it cannot be used. "+
		"Copy a working key from platform.deepseek.com > API keys, save it, then choose DeepSeek again.", res.Error().Error.Message)
	assert.Equal(t, api.AiProviderChoiceOff, a.aiProviders(owner).Active)

	require.Equal(t, http.StatusOK, choose("qwen").Status, "not checked while paid AI was paused: the key may well work")

	// A new key is being checked: it may be chosen again.
	res = a.request(http.MethodPut, "/v1/ai-providers/deepseek", owner, map[string]any{"model": "m-1", "apiKey": "sk-test-1111aaaa2222bbbb"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Equal(t, http.StatusOK, choose("deepseek").Status)
}

// A company with no AI in use is switched to the provider it saves a key
// for, before the key is checked. When that check fails, it goes back to
// what it used before, saying so in the audit trail; a check of a key
// replaced meanwhile changes nothing, and a key that passed keeps it.
func TestAnAutomaticSwitchIsUndoneWhenTheKeyFailsItsCheck(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret}) // the server has no AI of its own
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	save := func(key string) string {
		t.Helper()
		res := a.request(http.MethodPut, "/v1/ai-providers/deepseek", owner, map[string]any{"model": "deepseek-v4-flash", "apiKey": key})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		return savedSealed(t, tenant.ID, "deepseek")
	}
	checked := func(sealed string, ok bool, message string) {
		t.Helper()
		r := api.AiProviderCheckedJob{Provider: "deepseek", SealedKey: sealed, Ok: ok, Message: nullable.NewNullNullable[string]()}
		if message != "" {
			r.Message = nullable.NewNullableWithValue(message)
		}
		answerAIJob(t, a, aiConn, claimCheck(t, aiConn, sealed), api.JobKindAiproviderChecked, r)
	}
	status := func() api.AiStatus {
		t.Helper()
		var s api.AiStatus
		a.request(http.MethodGet, "/v1/ai-status", recruiter, nil).JSON(&s)
		return s
	}

	first := save("sk-test-0000aaaa1111bbbb")
	assert.Equal(t, api.AiProviderChoiceDeepseek, a.aiProviders(owner).Active, "switched while the key is checked")
	assert.True(t, a.assistantOn(recruiter))
	checked(first, false, keyRefused)
	st := a.aiProviders(owner)
	assert.Equal(t, api.AiProviderChoiceServer, st.Active, "back to what it used before: no AI")
	assert.Equal(t, api.AiProviderCheckStatusFailed, entryOf(st, "deepseek").Check.MustGet().Status)
	assert.False(t, a.assistantOn(recruiter), "no AI job is sent with a key that was refused")
	assert.False(t, status().Down, "a provider not in use puts up no notice")
	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT changes::text FROM audit_log
		WHERE tenant_id = $1 AND action = 'aiprovider.chosen' AND entity_id = 'server'`, tenant.ID).Scan(&changes))
	assert.JSONEq(t, `{"provider": {"from": "deepseek", "to": "server"}, "automatic": true,
		"reason": "check failed: your company's AI key was refused"}`, changes)
	assert.Equal(t, 1, countRows(t, `SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'aiprovider.chosen'
		AND entity_id = 'deepseek' AND changes->>'automatic' = 'true'`, tenant.ID), "the switch itself is audited too")

	// A key replaced while its check ran: that check's failure changes nothing.
	second := save("sk-test-2222aaaa3333bbbb")
	require.Equal(t, api.AiProviderChoiceDeepseek, a.aiProviders(owner).Active)
	third := save("sk-test-4444aaaa5555bbbb")
	checked(second, false, keyRefused)
	st = a.aiProviders(owner)
	assert.Equal(t, api.AiProviderChoiceDeepseek, st.Active, "the key checked is not the one saved now")
	assert.Equal(t, api.AiProviderCheckStatusQueued, entryOf(st, "deepseek").Check.MustGet().Status)

	checked(third, true, "")
	assert.Equal(t, api.AiProviderChoiceDeepseek, a.aiProviders(owner).Active, "the key works: the switch stays")
	assert.False(t, status().Down)

	// Kept since: a later failed check of the key in use does not switch
	// away (that is the company's to decide), but everyone is told at once.
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/ai-providers/deepseek/check", owner, nil).Status)
	checked(third, false, keyRefused)
	assert.Equal(t, api.AiProviderChoiceDeepseek, a.aiProviders(owner).Active)
	s := status()
	require.True(t, s.Down, "the notice goes up without waiting for an AI job to fail")
	assert.Equal(t, keyRefused, s.Message.MustGet())
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/ai-providers/deepseek/check", owner, nil).Status)
	checked(third, true, "")
	assert.False(t, status().Down, "and down once a check passes")

	// A long message in other scripts is cut at whole characters (it is saved, and shown).
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/ai-providers/deepseek/check", owner, nil).Status)
	checked(third, false, strings.Repeat("é", 600))
	got := entryOf(a.aiProviders(owner), "deepseek").Check.MustGet().Message.MustGet()
	assert.Equal(t, strings.Repeat("é", 500), got)
	assert.Equal(t, got, status().Message.MustGet())
}

// A mistyped model corrected while its check still waits (the same key): the
// first check's failure is about a model no longer saved, so it changes
// nothing; the second one's word counts, whichever comes back first.
func TestAnOlderCheckOfTheSameKeyChangesNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret}) // the server has no AI of its own
	aiConn := aiConnFor(t)
	for name, oldFirst := range map[string]bool{"older first": true, "newer first": false} {
		tenant := testutil.Current.NewTenant(t, api.RoleOwner)
		owner := tenant.Users[api.RoleOwner].Token
		save := func(input map[string]any) {
			t.Helper()
			res := a.request(http.MethodPut, "/v1/ai-providers/deepseek", owner, input)
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		}
		save(map[string]any{"model": "deepseek-typo", "apiKey": "sk-test-0000aaaa1111bbbb"})
		save(map[string]any{"model": "deepseek-v4-flash"})
		sealed := savedSealed(t, tenant.ID, "deepseek")

		jobs := map[string]claimedJob{}
		for range 2 {
			j := claimCheck(t, aiConn, sealed)
			var c api.AiProviderCheckJob
			require.NoError(t, json.Unmarshal(j.Payload, &c))
			jobs[c.Access.Model] = j
		}
		require.Len(t, jobs, 2, name)
		answer := func(model string, ok bool) {
			t.Helper()
			var c api.AiProviderCheckJob
			require.NoError(t, json.Unmarshal(jobs[model].Payload, &c))
			r := api.AiProviderCheckedJob{Provider: "deepseek", SealedKey: sealed, Ok: ok, Message: nullable.NewNullNullable[string](), CheckId: c.CheckId}
			if !ok {
				r.Message = nullable.NewNullableWithValue("the AI provider does not offer the model 'deepseek-typo': change it in Settings > AI provider")
			}
			answerAIJob(t, a, aiConn, jobs[model], api.JobKindAiproviderChecked, r)
		}
		if oldFirst {
			answer("deepseek-typo", false)
			st := a.aiProviders(owner)
			assert.Equal(t, api.AiProviderChoiceDeepseek, st.Active, "%s: not switched back for a model no longer saved", name)
			assert.Equal(t, api.AiProviderCheckStatusQueued, entryOf(st, "deepseek").Check.MustGet().Status, name)
			answer("deepseek-v4-flash", true)
		} else {
			answer("deepseek-v4-flash", true)
			answer("deepseek-typo", false)
		}
		st := a.aiProviders(owner)
		assert.Equal(t, api.AiProviderChoiceDeepseek, st.Active, name)
		assert.Equal(t, api.AiProviderCheckStatusOk, entryOf(st, "deepseek").Check.MustGet().Status, name)
	}
}

// The owner chooses another provider at the very moment the check of the one
// switched to by itself fails: what the owner chose stays.
func TestSwitchingBackNeverOverwritesWhatTheCompanyChoseMeanwhile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret}) // the server has no AI of its own
	ctx, admin := context.Background(), testutil.Current.Admin
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	for _, p := range []string{"deepseek", "qwen"} {
		res := a.request(http.MethodPut, "/v1/ai-providers/"+p, owner, map[string]any{"model": "m-1", "apiKey": "sk-test-0000aaaa1111bbbb"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	require.Equal(t, api.AiProviderChoiceDeepseek, a.aiProviders(owner).Active, "switched to the first one saved")
	body, err := json.Marshal(api.AiProviderCheckedJob{
		Provider: "deepseek", SealedKey: savedSealed(t, tenant.ID, "deepseek"), Ok: false, Message: nullable.NewNullableWithValue(keyRefused),
	})
	require.NoError(t, err)
	_, err = aiConnFor(t).Exec(ctx, `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenant.ID, string(api.JobKindAiproviderChecked), string(body))
	require.NoError(t, err)

	choosing, err := admin.Begin(ctx) // as Choose does, not yet committed
	require.NoError(t, err)
	defer func() { _ = choosing.Rollback(context.Background()) }()
	var pid int
	require.NoError(t, choosing.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
	_, err = choosing.Exec(ctx, `UPDATE ai_provider_choice SET provider = 'qwen', switched_from = NULL WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)

	w, err := app.NewWorker(a.deps, a.modules)
	require.NoError(t, err)
	w.Tenant = tenant.ID
	done := make(chan error, 1)
	go func() {
		_, err := w.RunOnce(ctx)
		done <- err
	}()
	require.Eventually(t, func() bool {
		var waiting int
		_ = admin.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))`, pid).Scan(&waiting)
		return waiting > 0
	}, 10*time.Second, 10*time.Millisecond, "the check's result waits for the choice")
	require.NoError(t, choosing.Commit(ctx))
	require.NoError(t, <-done)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	st := a.aiProviders(owner)
	assert.Equal(t, api.AiProviderCheckStatusFailed, entryOf(st, "deepseek").Check.MustGet().Status, "the check counted")
	assert.Equal(t, api.AiProviderChoiceQwen, st.Active, "what the owner chose stays")
}
