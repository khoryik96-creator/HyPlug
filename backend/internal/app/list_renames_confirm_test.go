package app_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// listOf is one of the company's lists as Settings shows it.
func (a *testApp) listOf(token string, name api.FieldListName) api.FieldList {
	a.t.Helper()
	var all api.FieldSettings
	a.request(http.MethodGet, "/v1/settings/fields", token, nil).JSON(&all)
	for _, l := range all.Lists {
		if l.Name == name {
			return l
		}
	}
	a.t.Fatalf("no list %s", name)
	return api.FieldList{}
}

// sent is a list's options as the editor sends them back, each changed by edit.
func sent(l api.FieldList, edit func(o api.FieldOption) map[string]any) []map[string]any {
	out := make([]map[string]any, 0, len(l.Options))
	for _, o := range l.Options {
		if m := edit(o); m != nil {
			out = append(out, m)
		}
	}
	return out
}

func asIs(o api.FieldOption) map[string]any {
	return map[string]any{"key": o.Key, "label": o.Label, "hidden": o.Hidden}
}

// A rename that reaches candidates changes nothing until it is confirmed:
// the save says how many candidates each rename would change. Changing the
// word in the list only (the new word added, the old one removed) needs no
// confirmation and leaves the candidates as they are.
func TestARenameOnCandidatesIsConfirmedFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	var ids []string
	for _, name := range []string{"Aina", "Wei"} {
		ids = append(ids, a.createCandidate(owner, map[string]any{"firstName": name, "certifications": []string{"CISCO"}}).Id)
	}
	certs := func() [][]string {
		var out [][]string
		for _, id := range ids {
			var c api.Candidate
			a.request(http.MethodGet, "/v1/candidates/"+id, owner, nil).JSON(&c)
			out = append(out, c.Certifications)
		}
		return out
	}
	list := a.listOf(owner, api.FieldListNameCertification)
	renamed := sent(list, func(o api.FieldOption) map[string]any {
		if o.Key == "CISCO" {
			return map[string]any{"key": "CISCO", "label": "Cisco CCNA", "hidden": false}
		}
		return asIs(o)
	})
	put := func(body map[string]any) *response {
		return a.request(http.MethodPut, "/v1/settings/fields/lists/certification", owner, body)
	}

	res := put(map[string]any{"options": renamed, "version": list.Version})
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	e := res.Error().Error
	assert.Equal(t, api.ErrorCodeSETTINGSRENAMENOTCONFIRMED, e.Code)
	require.NotNil(t, e.Details)
	assert.Equal(t, []any{map[string]any{"from": "CISCO", "to": "Cisco CCNA", "records": float64(2), "favourites": float64(0)}}, (*e.Details)["renamed"])
	assert.Equal(t, list.Version, a.listOf(owner, api.FieldListNameCertification).Version, "nothing saved")
	assert.Equal(t, [][]string{{"CISCO"}, {"CISCO"}}, certs(), "the candidates keep the word until it is confirmed")

	// Only the list: Cisco CCNA added, CISCO removed.
	listOnly := sent(list, func(o api.FieldOption) map[string]any {
		if o.Key == "CISCO" {
			return map[string]any{"label": "Cisco CCNA", "hidden": false}
		}
		return asIs(o)
	})
	res = put(map[string]any{"options": listOnly, "version": list.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, [][]string{{"CISCO"}, {"CISCO"}}, certs(), "the list changed, the candidates did not")

	// Confirmed, a rename goes ahead.
	now := a.listOf(owner, api.FieldListNameCertification)
	withOld := append(sent(now, asIs), map[string]any{"label": "CISCO", "hidden": false})
	require.Equal(t, http.StatusOK, put(map[string]any{"options": withOld}).Status)
	now = a.listOf(owner, api.FieldListNameCertification)
	again := sent(now, func(o api.FieldOption) map[string]any {
		switch o.Key {
		case "Cisco CCNA":
			return nil
		case "CISCO":
			return map[string]any{"key": "CISCO", "label": "Cisco CCNA", "hidden": false}
		}
		return asIs(o)
	})
	res = put(map[string]any{"options": again, "version": now.Version, "confirmRenames": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, [][]string{{"Cisco CCNA"}, {"Cisco CCNA"}}, certs())
}

// A rename reaching many candidates is recorded on each as
// candidate.word_renamed, which is no webhook event: a webhook listening for
// candidate.updated gets nothing from it.
func TestARenameSendsNoWebhookPerCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }))
	t.Cleanup(srv.Close)
	for _, name := range []string{"Aina", "Wei", "Siti"} {
		a.createCandidate(owner, map[string]any{"firstName": name, "skills": []string{"PHP"}})
	}
	res := a.request(http.MethodPost, "/v1/webhooks", owner, map[string]any{"url": srv.URL + "/hooks", "events": []string{"candidate.updated"}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	require.Equal(t, http.StatusOK, a.putRenamed(owner, api.FieldListNameItSkill, "PHP", "PHP 8").Status)
	var deliveries int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM webhook_delivery WHERE tenant_id = $1`, tenant.ID).Scan(&deliveries))
	assert.Zero(t, deliveries)
}

// Two saves of one list at the same moment never fail: the second waits for
// the first, then is refused as stale (it was based on the list before).
func TestSavesOfOneListAtOnceAreAConflictNotAFailure(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	first := a.listOf(owner, api.FieldListNameCandidateSource)
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", owner,
		map[string]any{"options": sent(first, asIs)}).Status, "saved once, so it has rows of its own")
	list := a.listOf(owner, api.FieldListNameCandidateSource)

	// Hold the list's rows, so every save is under way before any can finish.
	ctx := context.Background()
	hold, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = hold.Rollback(ctx) }()
	_, err = hold.Exec(ctx, `SELECT 1 FROM field_option WHERE tenant_id = $1 AND list = 'candidate_source' FOR UPDATE`, tenant.ID)
	require.NoError(t, err)

	const saves = 4
	statuses := make([]int, saves)
	var wg sync.WaitGroup
	for i := range saves {
		wg.Go(func() {
			options := append(sent(list, asIs), map[string]any{"label": "Job fair " + string(rune('A'+i)), "hidden": false})
			statuses[i] = a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", owner,
				map[string]any{"options": options, "version": list.Version}).Status
		})
	}
	waiting := func() int {
		var n int
		_ = testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'
			AND (query LIKE '%DELETE FROM field_option%' OR query LIKE '%field_list:%')`).Scan(&n)
		return n
	}
	deadline := time.Now().Add(5 * time.Second)
	for waiting() < saves && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	require.NoError(t, hold.Commit(ctx))
	wg.Wait()
	count := map[int]int{}
	for _, s := range statuses {
		count[s]++
	}
	assert.Equal(t, map[int]int{http.StatusOK: 1, http.StatusConflict: saves - 1}, count)
}

// The list's version changes with any change, not only its keys: a page
// that loaded it before a colleague relabelled or hid an option is refused.
func TestARelabelOrHideMakesASaveStale(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	for _, change := range []func(o api.FieldOption) map[string]any{
		func(o api.FieldOption) map[string]any { // relabelled
			m := asIs(o)
			if o.Key == "linkedin" {
				m["label"] = "LinkedIn Recruiter"
			}
			return m
		},
		func(o api.FieldOption) map[string]any { // hidden
			m := asIs(o)
			if o.Key == "linkedin" {
				m["hidden"] = !o.Hidden
			}
			return m
		},
	} {
		loaded := a.listOf(admin, api.FieldListNameCandidateSource)
		res := a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", owner, map[string]any{"options": sent(loaded, change), "version": loaded.Version})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		keys := make([]string, len(loaded.Options))
		for i, o := range loaded.Options {
			keys[i] = o.Key
		}
		res = a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", admin,
			map[string]any{"options": append(sent(loaded, asIs), map[string]any{"label": "Walk-in", "hidden": false}), "version": loaded.Version, "basedOn": keys})
		assert.Equal(t, http.StatusConflict, res.Status, "same keys, but changed since: %s", res.Body)
	}
}

// The database itself refuses the company-wide renames to someone who may
// not manage Settings, whatever the app does.
func TestOnlySettingsManagersMayRunTheRenames(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter]
	p := authz.NewPrincipal(tenant.ID, recruiter.ID, "", "", api.RoleRecruiter)
	for _, call := range []string{
		`SELECT app_rename_candidate_word('skills', 'PHP', 'PHP 8')`,
		`SELECT app_rename_favourite('itSkill', 'PHP', 'PHP 8')`,
	} {
		err := database.InTx(context.Background(), a.deps.Pool, p, func(tx pgx.Tx) error {
			_, err := tx.Exec(context.Background(), call)
			return err
		})
		var pgErr *pgconn.PgError
		require.ErrorAs(t, err, &pgErr, call)
		assert.Equal(t, "42501", pgErr.Code, call)
	}
}
