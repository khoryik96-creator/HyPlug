package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Beside the CVs (1.284.0) the typed text finds people by the words of their
// CVs too: those with that name, title or company first, each group newest
// first, page after page.
func TestATypedSearchLooksThroughTheCVsToo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	add := func(body map[string]any, cv string) string {
		c := a.createCandidate(token, body)
		if cv != "" {
			withCV(t, a, aiConn, token, c.Id, cv)
		}
		return c.Id
	}
	named := add(map[string]any{"firstName": "Payroll", "lastName": "Tan", "phone": "+60123456711", "availability": "looking"}, "")
	dana := add(map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant", "availability": "looking"},
		"Ran the payroll of 300 people and closed the month in SAP FICO by day five.")
	arif := add(map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "HR Executive", "availability": "passive"},
		"Payroll and leave for two plants. No SAP yet.")
	mei := add(map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Payrolls Lead"}, "")
	add(map[string]any{"firstName": "Bea", "lastName": "Lim", "currentTitle": "Storekeeper"}, "Counted stock at four warehouses.")

	search := func(body map[string]any) api.CandidateSearchPage {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/candidates/search", token, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.CandidateSearchPage
		res.JSON(&page)
		return page
	}
	ids := func(p api.CandidateSearchPage) []string {
		out := []string{}
		for _, h := range p.Items {
			out = append(out, h.Candidate.Id)
		}
		return out
	}
	with := func(q string, more ...any) map[string]any {
		body := map[string]any{"q": q, "qInCvs": true}
		for i := 0; i+1 < len(more); i += 2 {
			body[more[i].(string)] = more[i+1]
		}
		return body
	}

	page := search(map[string]any{"q": "payroll"})
	assert.Equal(t, []string{mei, named}, ids(page), "the quick search: names, titles and companies, newest first")
	assert.Empty(t, page.Terms)

	page = search(with("payroll"))
	assert.Equal(t, []string{mei, named, arif, dana}, ids(page), "those first, then the ones whose CV says it, each newest first")
	assert.Equal(t, []string{"payroll"}, page.Terms)
	assert.Equal(t, []api.CandidateSearchHitMatchedIn{api.CandidateSearchHitMatchedInCv}, page.Items[2].MatchedIn)
	assert.Contains(t, page.Items[2].CvSnippet.MustGet(), "[[Payroll]]")
	assert.Equal(t, []api.CandidateSearchHitMatchedIn{api.CandidateSearchHitMatchedInProfile}, page.Items[0].MatchedIn, "the title, in another form of the word")

	assert.Equal(t, []string{arif, dana}, ids(search(with("sap  payroll"))), "every word, anywhere in the CV")
	assert.Equal(t, []string{arif, dana}, ids(search(with(`payroll not "sap" (`))), "typed as it is: nothing in it is a rule, and a bracket is no mistake")
	assert.Equal(t, []string{named}, ids(search(with("+60 12-345 6711"))), "a phone number, as the quick search")

	t.Run("page after page", func(t *testing.T) {
		var got []string
		body := with("payroll", "limit", 1)
		for range 6 {
			page := search(body)
			got = append(got, ids(page)...)
			next, err := page.NextOffset.Get()
			if err != nil {
				break
			}
			body = with("payroll", "limit", 1, "offset", next)
		}
		assert.Equal(t, []string{mei, named, arif, dana}, got)
		// Beyond the largest offset a list goes on from the last one shown.
		page := search(with("payroll", "limit", 2))
		assert.Equal(t, []string{arif, dana}, ids(search(with("payroll", "cursor", page.NextCursor.MustGet()))))
	})

	t.Run("with filters, an order, a boolean and a role", func(t *testing.T) {
		assert.Equal(t, []string{named, dana}, ids(search(with("payroll", "availability", []string{"looking"}))))
		assert.Equal(t, []string{arif, dana, mei, named}, ids(search(with("payroll", "sort", "name"))), "a chosen order holds for everyone found")
		page := search(with("payroll", "boolean", "sap AND month"))
		assert.Equal(t, []string{dana}, ids(page), "both must hold")
		assert.Equal(t, []string{"sap", "month", "payroll"}, page.Terms)
		assert.Contains(t, page.Items[0].CvSnippet.MustGet(), "[[SAP]]")
		ranked := ids(search(with("payroll", "role", "HR executive")))
		require.Len(t, ranked, 4, "everyone the words find")
		assert.Equal(t, arif, ranked[0], "ranked for the role: who does it now first")
	})

	t.Run("the export holds the same people", func(t *testing.T) {
		owner := tenant.Users[api.RoleOwner].Token
		rows := csvRows(t, a.request(http.MethodPost, "/v1/candidates/export", owner, map[string]any{"format": "csv", "search": with("payroll", "limit", 1)}))
		names := []string{}
		for _, r := range rows[1:] {
			names = append(names, r[0])
		}
		assert.Equal(t, []string{"Mei Tan", "Payroll Tan", "Arif Rahman", "Dana Lim"}, names)
	})
}
