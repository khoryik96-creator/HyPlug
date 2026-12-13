package app_test

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Review of 1.181.0 (1.182.1): a company signing up is never given an
// address another company had (its shared links still find that company);
// Microsoft sign-in links by an address find the company that has it now;
// the job feeds opened at an old address link to the one the page has now.
func TestFormerCareersAddressesStayTheirCompanys(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	before := a.me(owner).Tenant.CareersSlug
	now := "moved-" + tenant.ID[len(tenant.ID)-8:]
	res := a.request(http.MethodPut, "/v1/agency/careers-address", owner, map[string]any{"slug": now})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	var given string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO tenant (name) VALUES ($1) RETURNING careers_slug`, before).Scan(&given))
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM tenant WHERE careers_slug = $1`, given)
	})
	assert.NotEqual(t, before, given, "a new company with the same name is not given the address another had")
	status, page := a.careersPage(before)
	require.Equal(t, http.StatusOK, status)
	assert.Equal(t, now, page.Slug, "the old address still finds the company that had it")

	feed := a.request(http.MethodGet, "/v1/public/careers/"+before+"/jobs.xml", "", nil)
	require.Equal(t, http.StatusOK, feed.Status)
	assert.Contains(t, string(feed.Body), "/careers/"+now, "the feed links to the address now")
	assert.NotContains(t, string(feed.Body), "/careers/"+before+"<")

	// Microsoft sign-in: a link by the address it had finds it; when another company has that address
	// now (as a sign-up could be given before 1.182.1), that company comes first.
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE tenant SET microsoft_sign_in = true, microsoft_tenant_id = $2 WHERE id = $1`,
		tenant.ID, newGUID())
	require.NoError(t, err)
	var first string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT tenant_id FROM app_microsoft_sign_in_tenants($1) LIMIT 1`, before).Scan(&first))
	assert.Equal(t, tenant.ID, first, "a link by the address it had finds it")
	var holder string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `UPDATE tenant SET careers_slug = $2, microsoft_sign_in = true, microsoft_tenant_id = $3
		WHERE careers_slug = $1 RETURNING id`, given, before, newGUID()).Scan(&holder))
	given = before
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT tenant_id FROM app_microsoft_sign_in_tenants($1) LIMIT 1`, before).Scan(&first))
	assert.Equal(t, holder, first, "the company that has the address now comes first")
}

// Review of 1.181.0 (1.182.1): two changes at the same moment both keep the
// address they replaced working; a company keeps at most 5 former addresses.
func TestCareersAddressChangesAtOnceAndAtMostFiveKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	tag := tenant.ID[len(tenant.ID)-8:]
	var wg sync.WaitGroup
	for _, c := range []struct{ token, slug string }{{owner, "alpha-" + tag}, {admin, "beta-" + tag}} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res := a.request(http.MethodPut, "/v1/agency/careers-address", c.token, map[string]any{"slug": c.slug})
			assert.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		}()
	}
	wg.Wait()
	current := a.me(owner).Tenant.CareersSlug
	for _, slug := range []string{"alpha-" + tag, "beta-" + tag} {
		status, page := a.careersPage(slug)
		require.Equal(t, http.StatusOK, status, "%s keeps working", slug)
		assert.Equal(t, current, page.Slug)
	}

	for i := range 7 {
		res := a.request(http.MethodPut, "/v1/agency/careers-address", owner, map[string]any{"slug": "name-" + tag + "-" + string(rune('a'+i))})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	var kept int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM tenant_former_slug WHERE tenant_id = $1`, tenant.ID).Scan(&kept))
	assert.Equal(t, 5, kept, "at most 5 former addresses")
	status, _ := a.careersPage("name-" + tag + "-f")
	assert.Equal(t, http.StatusOK, status, "the newest stay")
}

// Review of 1.182.1 (1.182.2): an address change that waited for another is
// timed when it got the company's lock, not when it began, so the former
// addresses keep the order they were replaced in (the oldest is trimmed).
func TestAFormerCareersAddressIsTimedWhenItWasReplaced(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	before := a.me(owner).Tenant.CareersSlug
	held, err := testutil.Current.Admin.Begin(ctx) // another change holding the company
	require.NoError(t, err)
	t.Cleanup(func() { _ = held.Rollback(context.Background()) })
	_, err = held.Exec(ctx, `SELECT 1 FROM tenant WHERE id = $1 FOR UPDATE`, tenant.ID)
	require.NoError(t, err)
	done := make(chan *response)
	go func() {
		done <- a.request(http.MethodPut, "/v1/agency/careers-address", owner, map[string]any{"slug": "timed-" + tenant.ID[len(tenant.ID)-8:]})
	}()
	time.Sleep(1500 * time.Millisecond)
	var released time.Time
	require.NoError(t, held.QueryRow(ctx, `SELECT clock_timestamp()`).Scan(&released))
	require.NoError(t, held.Commit(ctx))
	res := <-done
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var changed time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT changed_at FROM tenant_former_slug WHERE slug = $1`, before).Scan(&changed))
	assert.False(t, changed.Before(released), "timed when it got the lock (%s), not when it began (%s)", released, changed)
}
