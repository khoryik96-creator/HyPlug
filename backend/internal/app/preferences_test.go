package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestEachPersonChoosesTheirOwnCandidateColumns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token

	get := func(token string) api.Preferences {
		var p api.Preferences
		r := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, r.Status)
		r.JSON(&p)
		return p
	}
	assert.True(t, get(recruiter).CandidateColumns.IsNull(), "the default columns until one is chosen")

	chosen := []any{"nationality", "residence", "workAuthorization", "status"}
	r := a.request(http.MethodPut, "/v1/me/preferences", recruiter, map[string]any{"candidateColumns": chosen})
	require.Equal(t, http.StatusOK, r.Status)
	assert.Equal(t, []api.CandidateColumn{"nationality", "residence", "workAuthorization", "status"}, get(recruiter).CandidateColumns.MustGet(), "kept, in order")
	assert.True(t, get(sourcer).CandidateColumns.IsNull(), "someone else's choice is theirs alone")

	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", recruiter,
		map[string]any{"candidateColumns": []any{"status", "status"}}).Status)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", recruiter,
		map[string]any{"candidateColumns": []any{"shoeSize"}}).Status)

	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", recruiter, map[string]any{"candidateColumns": nil}).Status)
	assert.True(t, get(recruiter).CandidateColumns.IsNull(), "back to the default")
}

func TestEachPersonArrangesTheirOwnDashboard(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	me, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	prefs := func(token string) api.Preferences {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		return p
	}
	assert.True(t, prefs(me).DashboardBlocks.IsNull(), "the default order")

	// Columns first; then the dashboard's order, sent on its own, keeps them.
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"candidateColumns": []string{"status", "email"}}).Status)
	order := []string{"openJobs", "today", "numbers"}
	res := a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"dashboardBlocks": order})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	got := prefs(me)
	assert.Equal(t, []api.DashboardBlock{"openJobs", "today", "numbers"}, got.DashboardBlocks.MustGet())
	assert.Equal(t, []api.CandidateColumn{"status", "email"}, got.CandidateColumns.MustGet(), "left out: kept")
	assert.True(t, prefs(other).DashboardBlocks.IsNull(), "someone else's dashboard is theirs")

	assert.Equal(t, []string{"dashboardBlocks"}, fieldNames(t, a.request(http.MethodPut, "/v1/me/preferences", me,
		map[string]any{"dashboardBlocks": []string{"numbers", "numbers"}}).Error()))
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"dashboardBlocks": []string{"weather"}}).Status)

	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"dashboardBlocks": nil}).Status)
	assert.True(t, prefs(me).DashboardBlocks.IsNull(), "back to the default order")
	assert.Equal(t, []api.CandidateColumn{"status", "email"}, prefs(me).CandidateColumns.MustGet())
}

func TestEachPersonKeepsTheirOwnDropdownFavourites(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	me, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	favs := func(token string) api.Favourites {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		require.NotNil(t, p.Favourites)
		return *p.Favourites
	}
	none := favs(me)
	assert.Empty(t, *none.ItSkill, "none until chosen")
	assert.Empty(t, *none.Country)

	res := a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"favourites": map[string]any{
		"itSkill":        []string{"Java", " Python ", "java"}, // a repeat in another case counts once
		"specialization": []string{"Finance"},
		"country":        []string{"SG", "MY"},
		"industry":       []string{"0b7c0d2e-1111-4a4a-9c9c-000000000001"},
	}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	got := favs(me)
	assert.Equal(t, []string{"Java", "Python"}, *got.ItSkill, "in the order chosen")
	assert.Equal(t, []string{"SG", "MY"}, *got.Country)
	assert.Equal(t, []string{"Finance"}, *got.Specialization)
	assert.Len(t, *got.Industry, 1)
	assert.Empty(t, *got.Certification, "none chosen")
	assert.Empty(t, *favs(other).ItSkill, "someone else's favourites are theirs alone")

	// Saving one kind keeps the others.
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"favourites": map[string]any{"country": []string{"ID"}}}).Status)
	got = favs(me)
	assert.Equal(t, []string{"ID"}, *got.Country)
	assert.Equal(t, []string{"Java", "Python"}, *got.ItSkill, "a kind left out keeps its favourites")
	assert.Equal(t, []string{"Finance"}, *got.Specialization)

	// Changing the columns leaves the favourites as they are.
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"candidateColumns": []string{"status"}}).Status)
	assert.Equal(t, []string{"Java", "Python"}, *favs(me).ItSkill)

	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", me,
		map[string]any{"favourites": map[string]any{"country": []string{"Malaysia"}}}).Status, "countries are 2-letter codes")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", me,
		map[string]any{"favourites": map[string]any{"colour": []string{"red"}}}).Status, "only the dropdowns that have favourites")
}

func TestEachPersonHidesTheirOwnGettingStartedChecklist(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	me, other := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	dismissed := func(token string) bool {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		require.NotNil(t, p.GuideDismissed, "always answered")
		return *p.GuideDismissed
	}
	assert.False(t, dismissed(me), "shown until hidden")

	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"candidateColumns": []string{"status"}}).Status)
	res := a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"guideDismissed": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, dismissed(me))
	assert.False(t, dismissed(other), "someone else's checklist is theirs")

	// Other settings saved later leave it hidden; the help page shows it again.
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"dashboardBlocks": []string{"numbers"}}).Status)
	assert.True(t, dismissed(me), "left out: kept")
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"guideDismissed": false}).Status)
	assert.False(t, dismissed(me))

	var p api.Preferences
	a.request(http.MethodGet, "/v1/me/preferences", me, nil).JSON(&p)
	assert.Equal(t, []api.CandidateColumn{"status"}, p.CandidateColumns.MustGet(), "the columns stay as chosen")
}

func TestEachPersonKeepsTheNewestWhatsNewTheySaw(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	me, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleViewer].Token
	seen := func(token string) string {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		if p.WhatsNewSeen == nil {
			return ""
		}
		return *p.WhatsNewSeen
	}
	save := func(token string, body map[string]any) {
		res := a.request(http.MethodPut, "/v1/me/preferences", token, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	assert.Empty(t, seen(me), "nothing seen yet")

	save(me, map[string]any{"whatsNewSeen": "1.190.0"})
	assert.Equal(t, "1.190.0", seen(me))
	assert.Empty(t, seen(other), "someone else's is theirs (a viewer may keep one too)")
	save(other, map[string]any{"whatsNewSeen": "1.189.2"})
	assert.Equal(t, "1.189.2", seen(other))
	assert.Equal(t, "1.190.0", seen(me))

	// A tab still on an older version closing its panel never brings the newer one back.
	save(me, map[string]any{"whatsNewSeen": "1.189.9"})
	assert.Equal(t, "1.190.0", seen(me), "the newer one is kept")
	save(me, map[string]any{"whatsNewSeen": "1.190.10"})
	assert.Equal(t, "1.190.10", seen(me), "compared as numbers: 10 is after 9")
	save(me, map[string]any{"whatsNewSeen": "1.190.9"})
	assert.Equal(t, "1.190.10", seen(me))
	save(me, map[string]any{"guideDismissed": true})
	assert.Equal(t, "1.190.10", seen(me), "left out: kept")

	for _, bad := range []string{"", "v1.190.0", "1.190", "1.190.0.1", "1.190.0-beta", "99999.0.0"} {
		assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", me, map[string]any{"whatsNewSeen": bad}).Status, "%q is no version", bad)
	}
	assert.Equal(t, "1.190.10", seen(me))

	// The audit names only the versions kept: an older one sent changed nothing.
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT changes->>'whatsNewSeen' FROM audit_log
		WHERE tenant_id = $1 AND entity_id = $2 AND action = 'user.preferences_changed' AND changes ? 'whatsNewSeen' ORDER BY created_at, id`,
		tenant.ID, tenant.Users[api.RoleRecruiter].ID)
	require.NoError(t, err)
	audited, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	assert.Equal(t, []string{"1.190.0", "1.190.10"}, audited)
	save(me, map[string]any{"whatsNewSeen": "1.190.2"})
	var entries int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM audit_log
		WHERE tenant_id = $1 AND entity_id = $2 AND action = 'user.preferences_changed'`, tenant.ID, tenant.Users[api.RoleRecruiter].ID).Scan(&entries))
	assert.Equal(t, 3, entries, "1.190.0, 1.190.10 and hiding the checklist: nothing changed, nothing audited")
}

func TestEachPersonKeepsHowTheyFormatCvs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	me, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	prefs := func(token string) api.Preferences {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		return p
	}
	choices := func(change map[string]any) map[string]any {
		out := map[string]any{"alignment": "justify", "summary": true, "summaryLength": "detailed", "summaryFocus": "technology"}
		for k, v := range change {
			if out[k] = v; v == nil {
				delete(out, k)
			}
		}
		return map[string]any{"cvFormat": out}
	}
	save := func(token string, body map[string]any) {
		res := a.request(http.MethodPut, "/v1/me/preferences", token, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	assert.Nil(t, prefs(me).CvFormat, "asked until a CV is formatted")

	save(me, choices(nil))
	kept := api.CvFormatChoices{Alignment: "justify", Summary: true, SummaryLength: "detailed", SummaryFocus: "technology"}
	require.NotNil(t, prefs(me).CvFormat)
	assert.Equal(t, kept, *prefs(me).CvFormat)
	assert.Nil(t, prefs(other).CvFormat, "someone else's choices are theirs alone")
	save(other, choices(map[string]any{"alignment": "left", "summary": false, "summaryLength": "short", "summaryFocus": "general"}))
	assert.Equal(t, api.CvFormatChoices{Alignment: "left", Summary: false, SummaryLength: "short", SummaryFocus: "general"}, *prefs(other).CvFormat,
		"off, with the length it had for when it is on again")
	assert.Equal(t, kept, *prefs(me).CvFormat)

	// Another setting saved keeps them, and saving them keeps the others.
	save(me, map[string]any{"candidateColumns": []string{"status"}})
	assert.Equal(t, kept, *prefs(me).CvFormat, "left out: kept")
	save(me, choices(map[string]any{"summaryFocus": "leadership"}))
	assert.Equal(t, api.StudioCvSummaryFocus("leadership"), prefs(me).CvFormat.SummaryFocus)
	assert.Equal(t, []api.CandidateColumn{"status"}, prefs(me).CandidateColumns.MustGet())

	for name, bad := range map[string]map[string]any{
		"an alignment CV Studio has not": {"alignment": "right"},
		"centred":                        {"alignment": "center"},
		"no length":                      {"summaryLength": "none"},
		"another length":                 {"summaryLength": "very long"},
		"another focus":                  {"summaryFocus": "sales"},
		"on or off only":                 {"summary": "yes"},
		"a part left out":                {"alignment": nil},
		"the direction is not kept":      {"summaryDirection": "Confident"},
	} {
		assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", me, choices(bad)).Status, name)
	}
	assert.Equal(t, api.StudioCvAlignment("justify"), prefs(me).CvFormat.Alignment, "a refused save changes nothing")

	// The same choices again are no change, so not audited.
	save(me, choices(map[string]any{"summaryFocus": "leadership"}))
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT changes->'cvFormat'->>'summaryFocus' FROM audit_log
		WHERE tenant_id = $1 AND entity_id = $2 AND action = 'user.preferences_changed' AND changes ? 'cvFormat' ORDER BY created_at, id`,
		tenant.ID, tenant.Users[api.RoleRecruiter].ID)
	require.NoError(t, err)
	audited, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	assert.Equal(t, []string{"technology", "leadership"}, audited)

	// A choice since retired: asked again, never a CV formatted with something that is gone.
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE user_preference SET cv_format = jsonb_set(cv_format, '{summaryLength}', '"endless"')
		WHERE tenant_id = $1 AND user_id = $2`, tenant.ID, tenant.Users[api.RoleRecruiter].ID)
	require.NoError(t, err)
	assert.Nil(t, prefs(me).CvFormat)
}

// How Bola looks is each person's own (1.279.0): "it should be personal, their
// preference shouldn't affect others".
func TestBolaLooksAsEachPersonChose(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	me, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	prefs := func(token string) api.Preferences {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		return p
	}
	save := func(token string, body map[string]any) int {
		return a.request(http.MethodPut, "/v1/me/preferences", token, body).Status
	}
	assert.Nil(t, prefs(me).BolaLook, "none chosen: the app shows the one everyone starts with")

	require.Equal(t, http.StatusOK, save(me, map[string]any{"candidateColumns": []string{"status"}}))
	require.Equal(t, http.StatusOK, save(me, map[string]any{"bolaLook": "pearl"}))
	require.NotNil(t, prefs(me).BolaLook)
	assert.Equal(t, api.BolaLook("pearl"), *prefs(me).BolaLook)
	assert.Equal(t, []api.CandidateColumn{"status"}, prefs(me).CandidateColumns.MustGet(), "the other settings are kept")
	assert.Nil(t, prefs(owner).BolaLook, "nobody else's Bola changes, the owner's neither")
	require.Equal(t, http.StatusOK, save(owner, map[string]any{"bolaLook": "classic"}))
	assert.Equal(t, api.BolaLook("pearl"), *prefs(me).BolaLook, "nor by what the owner chooses")

	assert.Equal(t, http.StatusBadRequest, save(me, map[string]any{"bolaLook": "gold"}), "only the looks there are")
	assert.Equal(t, http.StatusBadRequest, save(me, map[string]any{"bolaLook": ""}))
	assert.Equal(t, api.BolaLook("pearl"), *prefs(me).BolaLook, "a refused save changes nothing")

	// The same look again is no change, so not audited.
	require.Equal(t, http.StatusOK, save(me, map[string]any{"bolaLook": "pearl"}))
	require.Equal(t, http.StatusOK, save(me, map[string]any{"bolaLook": "silk"}))
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT changes->>'bolaLook' FROM audit_log
		WHERE tenant_id = $1 AND entity_id = $2 AND action = 'user.preferences_changed' AND changes ? 'bolaLook' ORDER BY created_at, id`,
		tenant.ID, tenant.Users[api.RoleRecruiter].ID)
	require.NoError(t, err)
	audited, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	assert.Equal(t, []string{"pearl", "silk"}, audited)

	// A look since retired reads as none chosen, never as one the app cannot show.
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE user_preference SET bola_look = 'retired'
		WHERE tenant_id = $1 AND user_id = $2`, tenant.ID, tenant.Users[api.RoleRecruiter].ID)
	require.NoError(t, err)
	assert.Nil(t, prefs(me).BolaLook)
}

// How large Bola is, as how it looks, is each person's own (1.282.0).
func TestBolaIsAsLargeAsEachPersonChose(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	me, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	prefs := func(token string) api.Preferences {
		var p api.Preferences
		res := a.request(http.MethodGet, "/v1/me/preferences", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		return p
	}
	save := func(body map[string]any) int {
		return a.request(http.MethodPut, "/v1/me/preferences", me, body).Status
	}
	assert.Nil(t, prefs(me).BolaSize, "none chosen: the app shows the size everyone starts with")
	require.Equal(t, http.StatusOK, save(map[string]any{"bolaLook": "pearl"}))
	require.Equal(t, http.StatusOK, save(map[string]any{"bolaSize": 48}))
	require.NotNil(t, prefs(me).BolaSize)
	assert.Equal(t, 48, *prefs(me).BolaSize)
	assert.Equal(t, api.BolaLook("pearl"), *prefs(me).BolaLook, "the look is kept")
	assert.Nil(t, prefs(owner).BolaSize, "nobody else's Bola changes")

	for _, size := range []any{23, 57, 32.5, "large"} {
		assert.Equal(t, http.StatusBadRequest, save(map[string]any{"bolaSize": size}), "%v", size)
	}
	require.Equal(t, http.StatusOK, save(map[string]any{"bolaSize": 48}), "the same again")
	assert.Equal(t, 48, *prefs(me).BolaSize)
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'user.preferences_changed' AND changes ? 'bolaSize'`, tenant.ID),
		"audited once")
}
