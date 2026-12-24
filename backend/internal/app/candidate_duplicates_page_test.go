package app_test

// Candidates › Possible duplicates (1.192.0): the pairs of candidates who look
// like one person, with why, side by side; "Not the same person" is
// remembered, so the pair never comes back; only those who may merge see it.

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// pairOf is how the list names a pair: the older (smaller) id first.
func pairOf(x, y string) [2]string {
	if x < y {
		return [2]string{x, y}
	}
	return [2]string{y, x}
}

// duplicatePairs is Candidates › Possible duplicates, by pair.
func (a *testApp) duplicatePairs(token string) map[[2]string]api.CandidateDuplicatePair {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/candidates/duplicates", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.CandidateDuplicatePairs
	res.JSON(&list)
	out := map[[2]string]api.CandidateDuplicatePair{}
	for _, p := range list.Items {
		require.Less(a.t, p.A.Id, p.B.Id, "the one added first is on the left")
		out[[2]string{p.A.Id, p.B.Id}] = p
	}
	return out
}

func reasonsOf(p api.CandidateDuplicatePair) []string {
	out := []string{}
	for _, r := range p.Reasons {
		out = append(out, string(r))
	}
	return out
}

func TestPossibleDuplicatesShowWhyTwoCandidatesLookAlike(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token

	nurul := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Huda", "phone": "+60 13-222 3333", "currentTitle": "Accountant"})
	farid := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan", "phone": "013-222 3333"})
	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.tan@example.com"})
	meiAgain := a.createCandidate(token, map[string]any{"firstName": "mei", "lastName": "TAN", "email": "mei@example.org"})
	hafiz := a.createCandidate(token, map[string]any{"firstName": "Hafiz", "lastName": "Rahman", "linkedinUrl": "https://www.linkedin.com/in/hafiz-rahman-88"})
	wei := a.createCandidate(token, map[string]any{"firstName": "Wei Jie", "lastName": "Ong"})
	// Added before the one duplicate check joined the same LinkedIn profile.
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE candidate SET linkedin_url = 'https://my.linkedin.com/in/Hafiz-Rahman-88/' WHERE id = $1`, wei.Id)
	require.NoError(t, err)
	faridToo := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hasan", "currentTitle": "Auditor"})

	pairs := a.duplicatePairs(token)
	phone := pairs[pairOf(nurul.Id, farid.Id)]
	assert.Equal(t, []string{"same_phone"}, reasonsOf(phone), "the same number, either way it was written")
	assert.Equal(t, "add_candidate", phone.Via.MustGet(), "put on the list to review when Farid was added")
	assert.Equal(t, "Nurul Huda", phone.A.FullName, "side by side, the one added first on the left")
	assert.Equal(t, "Accountant", phone.A.CurrentTitle.MustGet())
	assert.Equal(t, "Farid Hassan", phone.B.FullName)
	assert.Equal(t, phone.A.Phone.MustGet(), phone.B.Phone.MustGet())
	assert.Equal(t, farid.Version, phone.B.Version, "the version, to merge into them")
	assert.Equal(t, []string{"same_name"}, reasonsOf(pairs[pairOf(mei.Id, meiAgain.Id)]), "the same name, whatever the case")
	assert.True(t, pairs[pairOf(mei.Id, meiAgain.Id)].Via.IsNull(), "not from the list to review")
	assert.Equal(t, []string{"same_linkedin"}, reasonsOf(pairs[pairOf(hafiz.Id, wei.Id)]), "the same profile, however written")
	assert.Equal(t, []string{"similar_name"}, reasonsOf(pairs[pairOf(farid.Id, faridToo.Id)]), "names at least 60% alike")
	assert.Len(t, pairs, 4, "no one else looks alike")

	t.Run("only those who may merge see the list", func(t *testing.T) {
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/candidates/duplicates", sourcer, nil).Status)
		res := a.request(http.MethodPost, "/v1/candidates/duplicates/not-same", sourcer, map[string]any{"candidateId": farid.Id, "otherId": nurul.Id})
		assert.Equal(t, http.StatusForbidden, res.Status)
		assert.Contains(t, a.duplicatePairs(token), pairOf(nurul.Id, farid.Id), "nothing remembered")
	})

	t.Run("Not the same person is remembered", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates/duplicates/not-same", token, map[string]any{"candidateId": farid.Id, "otherId": nurul.Id})
		require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
		pairs := a.duplicatePairs(token)
		assert.NotContains(t, pairs, pairOf(nurul.Id, farid.Id), "the pair is off the list")
		assert.Len(t, pairs, 3, "the others stay")
		assert.Equal(t, []map[string]any{{"otherId": nurul.Id}}, auditChanges(t, farid.Id, "candidate.not_duplicate"), "audited, ids only")

		// A third candidate with the number pairs with both; the two said apart stay apart.
		siew := a.createCandidate(token, map[string]any{"firstName": "Siew Ling", "lastName": "Chan", "phone": "+60132223333"})
		res = a.request(http.MethodPatch, "/v1/candidates/"+farid.Id, token, map[string]any{"version": farid.Version, "currentTitle": "Finance Manager"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		pairs = a.duplicatePairs(token)
		assert.NotContains(t, pairs, pairOf(nurul.Id, farid.Id), "never comes back")
		assert.Contains(t, pairs, pairOf(nurul.Id, siew.Id))
		assert.Contains(t, pairs, pairOf(farid.Id, siew.Id))
		res = a.request(http.MethodPost, "/v1/candidates/duplicates/not-same", token, map[string]any{"candidateId": nurul.Id, "otherId": farid.Id})
		assert.Equal(t, http.StatusNoContent, res.Status, "saying it twice is fine")

		res = a.request(http.MethodPost, "/v1/candidates/duplicates/not-same", token, map[string]any{"candidateId": farid.Id, "otherId": farid.Id})
		assert.Equal(t, http.StatusBadRequest, res.Status, "two candidates")
		res = a.request(http.MethodPost, "/v1/candidates/duplicates/not-same", token, map[string]any{"candidateId": farid.Id, "otherId": "cand_01jbz6w0m0k8q9x2r3s4t5v6w7"})
		assert.Equal(t, http.StatusNotFound, res.Status)
	})

	t.Run("a pair merged is off the list", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates/"+mei.Id+"/merge", token, map[string]any{"duplicateId": meiAgain.Id, "version": mei.Version})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.NotContains(t, a.duplicatePairs(token), pairOf(mei.Id, meiAgain.Id))
	})
}

// After a large import the newest names alike alone would fill the list.
func TestPossibleDuplicatesPutTheSurestFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for _, c := range [][3]string{
		{"Nurul", "Huda", "+60132223333"}, {"Wei Jie", "Ong", "+60132223333"}, // the same phone, added first
		{"Mei", "Tan", ""}, {"Mei", "Tan", "+60132224444"}, // the same name
		{"Farid", "Hassan", ""}, {"Farid", "Hasan", ""}, // names alike, the newest
		{"Hafiz", "Rahman", "+60132225555"}, {"Hafizah", "Rahman", "+60132225555"}, // both
	} {
		body := map[string]any{"firstName": c[0], "lastName": c[1]}
		if c[2] != "" {
			body["phone"] = c[2]
		}
		a.createCandidate(token, body)
	}
	res := a.request(http.MethodGet, "/v1/candidates/duplicates", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.CandidateDuplicatePairs
	res.JSON(&list)
	var order []string
	for _, p := range list.Items {
		order = append(order, p.B.FullName+": "+strings.Join(reasonsOf(p), ", "))
	}
	assert.Equal(t, []string{"Hafizah Rahman: same_phone, similar_name", "Wei Jie Ong: same_phone", "Mei Tan: same_name", "Farid Hasan: similar_name"}, order,
		"a shared phone, then the same name, then one alike; each newest first")
}

func TestPossibleDuplicatesLeaveOutCandidatesTheUserMayNotSee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	mine := testutil.Current.NewTenant(t, api.RoleRecruiter)
	theirs := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := mine.Users[api.RoleRecruiter].Token
	other := theirs.Users[api.RoleRecruiter].Token
	a.createCandidate(token, map[string]any{"firstName": "Aisyah", "lastName": "Rahman", "phone": "+60 17-555 0101"})
	a.createCandidate(other, map[string]any{"firstName": "Aisyah", "lastName": "Rahman", "phone": "+60 17-555 0101"})
	assert.Empty(t, a.duplicatePairs(token), "another company's candidates are never paired with yours")
}
