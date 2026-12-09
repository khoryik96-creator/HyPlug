package leads_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

const fakeKey = "sk-test-0123456789abcdef"

// fakeProviders answers as each search API does, at <base>/<provider>/...,
// and remembers each request: no real API is ever called.
type fakeProviders struct {
	t        *testing.T
	requests []*http.Request
	bodies   []map[string]any
	status   int
}

func (f *fakeProviders) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body := map[string]any{}
	if r.Body != nil {
		_ = json.NewDecoder(r.Body).Decode(&body)
	}
	f.requests, f.bodies = append(f.requests, r), append(f.bodies, body)
	if f.status != 0 {
		w.WriteHeader(f.status)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	switch {
	case r.URL.Path == "/tavily/search":
		_, _ = fmt.Fprint(w, `{"results":[{"title":"Finance Manager - Maju Logistik","url":"https://careers.maju.com.my/jobs/finance-manager-123","content":"Lead month-end closing.","published_date":"2026-12-01"}]}`)
	case r.URL.Path == "/brave/res/v1/web/search":
		_, _ = fmt.Fprint(w, `{"web":{"results":[{"title":"<strong>Finance Manager</strong> at Maybank","url":"https://www.linkedin.com/jobs/view/4012345678/","description":"Maybank &amp; partners","page_age":"2026-12-02T10:00:00"}]}}`)
	case r.URL.Path == "/serper/search":
		_, _ = fmt.Fprint(w, `{"organic":[{"title":"Finance Manager | Grab","link":"https://my.jobstreet.com/job/81234567","snippet":"Apply now","date":"3 days ago"}]}`)
	case r.URL.Path == "/serpapi/search.json" && r.URL.Query().Get("engine") == "google_jobs":
		if strings.Contains(r.URL.Query().Get("q"), "Nothing") {
			_, _ = fmt.Fprint(w, `{"jobs_results":[]}`)
			return
		}
		_, _ = fmt.Fprint(w, `{"jobs_results":[{"title":"Finance Manager","company_name":"Axiata","location":"Kuala Lumpur","description":"Own the books.",
			"apply_options":[{"title":"Google","link":"https://www.google.com/search?q=x"},{"title":"Axiata","link":"https://careers.axiata.com/job/finance-manager-77"}],
			"detected_extensions":{"posted_at":"2 days ago"}}]}`)
	case r.URL.Path == "/serpapi/search.json":
		_, _ = fmt.Fprint(w, `{"organic_results":[{"title":"Accountant at CIMB","link":"https://www.linkedin.com/jobs/view/999/","snippet":"CIMB is hiring"}]}`)
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

func fakeClient(t *testing.T) (leads.SearchClient, *fakeProviders) {
	t.Helper()
	f := &fakeProviders{t: t}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	return leads.SearchClient{HTTP: srv.Client(), BaseURL: srv.URL}, f
}

func TestTavilyIsAskedWithTheKeyInItsHeader(t *testing.T) {
	c, f := fakeClient(t)
	hits, err := c.Search(context.Background(), leads.SearchTavily, fakeKey, `"Finance Manager" Malaysia`, 7, nil)
	require.NoError(t, err)
	require.Len(t, hits, 1)
	assert.Equal(t, "Finance Manager - Maju Logistik", hits[0].Title)
	assert.Equal(t, "https://careers.maju.com.my/jobs/finance-manager-123", hits[0].URL)
	assert.Equal(t, "Lead month-end closing.", hits[0].Snippet)
	assert.Equal(t, "2026-12-01", hits[0].Published)
	assert.Equal(t, http.MethodPost, f.requests[0].Method)
	assert.Equal(t, "Bearer "+fakeKey, f.requests[0].Header.Get("Authorization"))
	assert.Equal(t, `"Finance Manager" Malaysia`, f.bodies[0]["query"])
	assert.InDelta(t, 7, f.bodies[0]["max_results"], 0)
}

func TestBraveIsAskedWithItsTokenAndItsMarkupTakenOut(t *testing.T) {
	c, f := fakeClient(t)
	hits, err := c.Search(context.Background(), leads.SearchBrave, fakeKey, "Finance Manager", 30, nil)
	require.NoError(t, err)
	require.Len(t, hits, 1)
	assert.Equal(t, "Finance Manager at Maybank", hits[0].Title)
	assert.Equal(t, "Maybank & partners", hits[0].Snippet)
	assert.Equal(t, fakeKey, f.requests[0].Header.Get("X-Subscription-Token"))
	assert.Equal(t, "20", f.requests[0].URL.Query().Get("count"), "Brave gives at most 20")
}

func TestSerperIsAskedWithItsKeyHeader(t *testing.T) {
	c, f := fakeClient(t)
	hits, err := c.Search(context.Background(), leads.SearchSerper, fakeKey, "Finance Manager", 5, nil)
	require.NoError(t, err)
	require.Len(t, hits, 1)
	assert.Equal(t, "https://my.jobstreet.com/job/81234567", hits[0].URL)
	assert.Equal(t, "3 days ago", hits[0].Published)
	assert.Equal(t, fakeKey, f.requests[0].Header.Get("X-API-KEY"))
	assert.Equal(t, "Finance Manager", f.bodies[0]["q"])
}

func TestSerpAPIAsksGoogleJobsFirstAndTakesTheEmployersPage(t *testing.T) {
	c, f := fakeClient(t)
	hits, err := c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, `"Finance Manager" Malaysia -intern`, 5, nil)
	require.NoError(t, err)
	require.Len(t, hits, 1)
	assert.Equal(t, "https://careers.axiata.com/job/finance-manager-77", hits[0].URL, "never Google's own page")
	assert.Equal(t, "Axiata", hits[0].Company)
	assert.Equal(t, "Kuala Lumpur", hits[0].Location)
	q := f.requests[0].URL.Query()
	assert.Equal(t, "google_jobs", q.Get("engine"))
	assert.Equal(t, "Finance Manager Malaysia jobs", q.Get("q"))
	assert.Equal(t, fakeKey, q.Get("api_key"))
	assert.Len(t, f.requests, 1)
}

func TestSerpAPIFallsBackToGoogleAndKeepsASitesQuery(t *testing.T) {
	c, f := fakeClient(t)
	hits, err := c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, "Nothing Accountant", 5, nil)
	require.NoError(t, err)
	require.Len(t, hits, 1)
	assert.Equal(t, "https://www.linkedin.com/jobs/view/999/", hits[0].URL)
	require.Len(t, f.requests, 2)
	assert.Equal(t, "google", f.requests[1].URL.Query().Get("engine"))

	_, err = c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, "site:linkedin.com/jobs Accountant", 5, nil)
	require.NoError(t, err)
	require.Len(t, f.requests, 3, "a site's query goes straight to Google's results")
	assert.Equal(t, "google", f.requests[2].URL.Query().Get("engine"))
	assert.Equal(t, "site:linkedin.com/jobs Accountant", f.requests[2].URL.Query().Get("q"))
}

// Review of 1.160.0: SerpAPI's fall back to Google's results is a second
// paid search, made uncounted. It is asked for first now, and not made
// when the cap says no; a refused key is not tried again on Google's results.
func TestSerpAPIsSecondSearchIsCountedFirst(t *testing.T) {
	c, f := fakeClient(t)
	asked := 0
	hits, err := c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, "Nothing Accountant", 5, func() bool { asked++; return true })
	require.NoError(t, err)
	assert.Len(t, hits, 1)
	assert.Equal(t, 1, asked, "the second search counted")
	require.Len(t, f.requests, 2)

	hits, err = c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, "Nothing Accountant", 5, func() bool { asked++; return false })
	require.NoError(t, err)
	assert.Empty(t, hits)
	assert.Equal(t, 2, asked)
	assert.Len(t, f.requests, 3, "not made: the cap is reached")

	c, f = fakeClient(t)
	f.status = http.StatusUnauthorized
	_, err = c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, "Finance Manager", 5, func() bool { asked++; return true })
	require.Error(t, err)
	assert.True(t, leads.IsFatal(err))
	assert.Len(t, f.requests, 1, "the key refused: Google's results are not asked")
	assert.Equal(t, 2, asked)
}

func TestAProvidersFailureIsSaidWithoutTheKey(t *testing.T) {
	cases := map[int]string{
		http.StatusUnauthorized:        "refused the API key",
		http.StatusForbidden:           "refused the API key",
		http.StatusTooManyRequests:     "searches are used up",
		http.StatusPaymentRequired:     "searches are used up",
		http.StatusInternalServerError: "HTTP 500",
	}
	for status, said := range cases {
		for _, provider := range leads.SearchAPIs {
			c, f := fakeClient(t)
			f.status = status
			_, err := c.Search(context.Background(), provider, fakeKey, "Accountant site:example.com", 5, nil)
			require.Error(t, err, provider)
			var pe *leads.ProviderError
			require.ErrorAs(t, err, &pe)
			assert.Contains(t, pe.Message, said, provider)
			assert.Equal(t, status != http.StatusInternalServerError, pe.Fatal, "%s %d: every search would fail so", provider, status)
			assert.Contains(t, pe.Message, leads.ProviderName(provider))
			assert.NotContains(t, err.Error(), fakeKey)
			assert.NotContains(t, err.Error(), "http")
		}
	}
}

func TestAnUnreachableOrSlowProviderIsSaidWithoutItsAddress(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	address := srv.URL
	srv.Close()
	c := leads.SearchClient{HTTP: &http.Client{}, BaseURL: address}
	_, err := c.Search(context.Background(), leads.SearchSerpAPI, fakeKey, "site:x.com Accountant", 5, nil)
	require.Error(t, err)
	assert.Equal(t, "SerpAPI could not be reached", err.Error())

	done := make(chan struct{})
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-done:
		}
	}))
	t.Cleanup(slow.Close)
	t.Cleanup(func() { close(done) }) // runs first: the handler ends before the server closes
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	_, err = leads.SearchClient{HTTP: slow.Client(), BaseURL: slow.URL}.Search(ctx, leads.SearchTavily, fakeKey, "Accountant", 5, nil)
	require.Error(t, err)
	assert.Equal(t, "Tavily did not answer in time", err.Error())
}

func TestGoogleJobsQueryIsPlainWords(t *testing.T) {
	assert.Equal(t, "Finance Manager Malaysia jobs", leads.GoogleJobsQuery(`site:linkedin.com/jobs "Finance Manager" Malaysia -intern`))
	assert.Equal(t, "Accountant Controller job openings", leads.GoogleJobsQuery(`Accountant OR Controller job openings`))
}
