package app_test

// A candidate found by their LinkedIn profile, however its address is
// written: before a profile is imported from a pasted LinkedIn link, HyPlug
// looks for them (a LinkedIn PDF rarely has an email to join them by).

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestACandidateIsFoundByTheirLinkedInProfileHoweverItIsWritten(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	siti := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "linkedinUrl": "https://www.linkedin.com/in/Siti-Aisyah-123"})
	a.createCandidate(token, map[string]any{"firstName": "Ana", "lastName": "Lim", "linkedinUrl": "linkedin.com/in/ana-lim"})
	a.createCandidate(other, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "linkedinUrl": "linkedin.com/in/siti-aisyah-123"})
	// An address with more after the person's part, as CVs often give it.
	wei := a.createCandidate(token, map[string]any{"firstName": "Wei", "lastName": "Ming", "linkedinUrl": "https://my.linkedin.com/in/Wei-Ming-88/en"})

	find := func(token, written string) []string {
		var page api.CandidatePage
		res := a.request(http.MethodGet, "/v1/candidates?linkedin="+url.QueryEscape(written), token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&page)
		ids := []string{}
		for _, c := range page.Items {
			ids = append(ids, c.Id)
		}
		return ids
	}
	for _, written := range []string{
		"my.linkedin.com/in/siti-aisyah-123/?originalSubdomain=my",
		"https://www.linkedin.com/in/SITI-AISYAH-123/",
		"http://linkedin.com/in/Siti-Aisyah-123",
	} {
		assert.Equal(t, []string{siti.Id}, find(token, written), written)
	}
	for _, written := range []string{"linkedin.com/in/wei-ming-88", "https://www.linkedin.com/in/wei-ming-88/details/experience/"} {
		assert.Equal(t, []string{wei.Id}, find(token, written), written)
	}
	assert.Empty(t, find(token, "linkedin.com/in/wei-ming"), "another person whose part begins the same")
	assert.Empty(t, find(token, "linkedin.com/in/nobody-here"), "no one has it: none, not everyone")
	assert.Len(t, find(other, "linkedin.com/in/siti-aisyah-123"), 1, "another agency's candidate is theirs alone")

	for _, bad := range []string{"example.com/in/siti", "lnkd.in/abc"} {
		res := a.request(http.MethodGet, "/v1/candidates?linkedin="+url.QueryEscape(bad), token, nil)
		require.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", bad, res.Body)
		assert.Equal(t, []string{"linkedin"}, fieldNames(t, res.Error()), bad)
	}
}

func TestTheLinkedInFilterKeepsToAFolder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	siti := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "linkedinUrl": "linkedin.com/in/siti-aisyah-123"})
	var folder api.Folder
	res := a.request(http.MethodPost, "/v1/folders", token, map[string]any{"kind": "candidate", "name": "Finance"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res.JSON(&folder)

	list := func() int {
		var page api.CandidatePage
		res := a.request(http.MethodGet, "/v1/candidates?linkedin=linkedin.com/in/siti-aisyah-123&folder="+folder.Id, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&page)
		return len(page.Items)
	}
	assert.Equal(t, 0, list(), "not in the folder")
	res = a.request(http.MethodPost, "/v1/folders/"+folder.Id+"/items", token, map[string]any{"itemIds": []string{siti.Id}})
	require.Less(t, res.Status, 300, "%s", res.Body)
	assert.Equal(t, 1, list())
}
