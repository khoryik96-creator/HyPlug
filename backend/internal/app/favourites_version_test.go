package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Favourites carry a version: a save from older favourites (another tab, or
// from before a word was renamed in Settings) is refused instead of undoing
// that change; a save without one is saved as it is.
func TestAStaleFavouritesSaveIsRefused(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	prefs := func() api.Preferences {
		var p api.Preferences
		a.request(http.MethodGet, "/v1/me/preferences", recruiter, nil).JSON(&p)
		require.NotNil(t, p.FavouritesVersion)
		return p
	}
	put := func(version int, words ...string) *response {
		return a.request(http.MethodPut, "/v1/me/preferences", recruiter, map[string]any{
			"favourites": map[string]any{"itSkill": words}, "favouritesVersion": version})
	}
	start := *prefs().FavouritesVersion
	res := put(start, "PHP", "Java")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var saved api.Preferences
	res.JSON(&saved)
	assert.Equal(t, start+1, *saved.FavouritesVersion)

	res = put(start, "Python") // another tab, loaded before
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"PHP", "Java"}, *prefs().Favourites.ItSkill)

	// A word renamed in Settings is renamed in the favourites too, with a new version.
	require.Equal(t, http.StatusOK, a.putRenamed(owner, api.FieldListNameItSkill, "PHP", "PHP 8").Status)
	after := prefs()
	assert.Equal(t, []string{"PHP 8", "Java"}, *after.Favourites.ItSkill)
	res = put(*saved.FavouritesVersion, "PHP", "Java", "Python")
	assert.Equal(t, http.StatusConflict, res.Status, "a page from before the rename would put PHP back: %s", res.Body)
	require.Equal(t, http.StatusOK, put(*after.FavouritesVersion, "PHP 8", "Java", "Python").Status)

	res = a.request(http.MethodPut, "/v1/me/preferences", recruiter, map[string]any{"favourites": map[string]any{"itSkill": []string{"Java"}}})
	require.Equal(t, http.StatusOK, res.Status, "without a version: saved as it is")
	assert.Equal(t, []string{"Java"}, *prefs().Favourites.ItSkill)
}

// The signed-in user is told the agency's time zone, so the web app's
// "last year" and "this year" are the agency's days.
func TestMeSaysTheAgencysTimeZone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_TIME_ZONE": "Asia/Kuala_Lumpur"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	var me api.Me
	a.request(http.MethodGet, "/v1/me", tenant.Users[api.RoleRecruiter].Token, nil).JSON(&me)
	assert.Equal(t, "Asia/Kuala_Lumpur", me.TimeZone)
}
