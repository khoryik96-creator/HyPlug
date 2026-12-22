package app_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// addListWords adds words to one of the company's lists (as an owner or
// admin does in Settings): a candidate's specialization, skills and
// certifications come from them.
func (a *testApp) addListWords(token string, name api.FieldListName, words ...string) {
	a.t.Helper()
	l := a.listOf(token, name)
	options := sent(l, asIs)
	for _, w := range words {
		if !slices.ContainsFunc(l.Options, func(o api.FieldOption) bool { return strings.EqualFold(o.Label, w) }) {
			options = append(options, map[string]any{"label": w, "hidden": false})
		}
	}
	res := a.request(http.MethodPut, "/v1/settings/fields/lists/"+string(name), token, map[string]any{"options": options})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
}

// A candidate's specialization, IT skills and certifications are words from
// the company's lists (ignoring case), on the server as in the dropdowns. A
// word the candidate already has stays, even once out of the list.
func TestCandidateWordsComeFromTheCompanysLists(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token

	for field, value := range map[string]any{"skills": []string{"Python", "Rust"}, "certifications": []string{"PMP"}, "specialization": "Astrology"} {
		res := a.request(http.MethodPost, "/v1/candidates", recruiter, map[string]any{"firstName": "Aina", field: value})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", field, res.Body)
		assert.Equal(t, []string{field}, fieldNames(t, res.Error()), field)
	}
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Aina", "skills": []string{"python", "PHP"}, "certifications": []string{"acca"},
		"specialization": "marketing"})
	assert.Equal(t, []string{"python", "PHP"}, c.Skills, "in the list, ignoring case")

	// PHP leaves the list: Aina keeps it and can still be saved, but no one
	// gets it newly.
	l := a.listOf(owner, api.FieldListNameItSkill)
	res := a.request(http.MethodPut, "/v1/settings/fields/lists/it_skill", owner, map[string]any{"options": sent(l, func(o api.FieldOption) map[string]any {
		if o.Key == "PHP" {
			return nil
		}
		return asIs(o)
	})})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, recruiter, map[string]any{"version": c.Version, "skills": []string{"PHP", "python", "Java"}})
	require.Equal(t, http.StatusOK, res.Status, "her own PHP stays: %s", res.Body)
	res.JSON(&c)
	res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, recruiter, map[string]any{"version": c.Version, "skills": []string{"PHP", "Rust", "Java", "Excel"}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	// Every one not in the list at once: the CV review takes them out for a role that may not read the list.
	assert.Equal(t, []any{map[string]any{"field": "skills", "message": `"Rust", "Excel" are not in your company's IT skills list (Settings)`,
		"values": []any{"Rust", "Excel"}}}, (*res.Error().Error.Details)["fields"])
	other := a.request(http.MethodPost, "/v1/candidates", recruiter, map[string]any{"firstName": "Wei", "skills": []string{"PHP"}})
	assert.Equal(t, http.StatusBadRequest, other.Status, "no longer in the list: %s", other.Body)
}
