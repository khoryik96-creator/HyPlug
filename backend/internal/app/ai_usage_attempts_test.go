package app_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// From the owner's post-migration report (P1): an AI attempt that failed after
// the AI answered was charged by the provider but never counted, so a retried
// reading cost more than the month's use showed. The AI worker reports it
// (ai.attempt_spent); it counts under the job's feature, once per attempt.
// From the review of 1.62.0: a job tried again in Settings > System starts
// again at attempt 1, so its attempts' spend was dropped as already
// counted: each attempt has its own id now. And a failed attempt is not a
// use: its tokens count, and the report shows it apart.
func TestAFailedAIAttemptStillCounts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	report := func(attempt int, id string) {
		_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO job (tenant_id, queue, kind, payload)
			VALUES ($1, 'core', 'ai.attempt_spent', jsonb_build_object('jobId', 'job_01jbz6w0m0k8q9x2r3s4t5v6w7',
			  'jobKind', 'document.parse_cv', 'attempt', $2::int, 'inputTokens', 1200, 'outputTokens', 300)
			  || CASE WHEN $3 = '' THEN '{}'::jsonb ELSE jsonb_build_object('attemptId', $3::text) END)`, tenant.ID, attempt, id)
		require.NoError(t, err)
	}
	report(1, "")                                     // an AI worker of before attempt ids
	report(1, "")                                     // the same attempt told twice
	report(2, "6f1d2a4e-0c1b-4f7e-9a51-3b2c1d0e9f87") // the retry failed too
	report(2, "6f1d2a4e-0c1b-4f7e-9a51-3b2c1d0e9f87") // told twice
	report(1, "0b7c3e9a-5d2f-4a18-8e6b-7c9d1f2a3b45") // tried again in Settings > System: attempt 1 again
	runCoreJobsUntilIdle(t, a, tenant.ID)

	usage := a.aiUsage(owner, "")
	var cv *api.AiUsageFeature
	for i := range usage.ByFeature {
		if usage.ByFeature[i].Feature == api.AiFeatureCvReading {
			cv = &usage.ByFeature[i]
		}
	}
	require.NotNil(t, cv, "counted under CV reading")
	assert.EqualValues(t, 3, cv.FailedAttempts, "each attempt once, the one tried again included")
	assert.EqualValues(t, 0, cv.Uses, "a failed attempt is not a use")
	assert.EqualValues(t, 3600, cv.InputTokens, "its tokens count")
	assert.EqualValues(t, 900, cv.OutputTokens)
	assert.EqualValues(t, 0, usage.Uses)
	for _, p := range usage.ByPerson {
		assert.EqualValues(t, 0, p.Uses, "nor anyone's use")
	}
}
