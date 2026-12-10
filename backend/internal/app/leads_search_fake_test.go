package app_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// searchKey is the search API key tests save: it must never come back in a
// response, an audit entry or a log line.
const searchKey = "tvly-test-key-0123456789-WXYZ"

// fakeSearchAPI stands in for the search APIs (HP_LEADS_SEARCH_URL): it
// answers as Tavily does, with ads for any query, and refuses any other key.
// No test ever calls a real, paid API.
type fakeSearchAPI struct {
	mu      sync.Mutex
	queries []string
	asked   []int               // how many results each search asked for
	fail    int                 // answer every search with this HTTP status
	ads     []map[string]string // nil: fakeAds
	during  func()              // run while each search is being answered
	URL     string
}

func newFakeSearchAPI(t *testing.T) *fakeSearchAPI {
	t.Helper()
	f := &fakeSearchAPI{}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	f.URL = srv.URL
	return f
}

// fakeAds are what the stand-in finds: three ads of their own, and a
// listing and an article (never kept).
var fakeAds = []map[string]string{
	{"title": "Finance Manager at Maybank", "url": "https://www.linkedin.com/jobs/view/4012345678/", "content": "Maybank is hiring in Kuala Lumpur, Malaysia. Posted 2 days ago"},
	{"title": "Finance Manager | Grab", "url": "https://my.jobstreet.com/job/81234567", "content": "Grab Malaysia. Apply now"},
	{"title": "Senior Data Engineer - Axiata", "url": "https://careers.axiata.com/job/senior-data-engineer-77", "content": "Axiata, Kuala Lumpur, Malaysia. Airflow, dbt, Snowflake and Python."},
	{"title": "Finance Manager jobs in Malaysia", "url": "https://www.linkedin.com/jobs/search/?keywords=finance%20manager", "content": "1,000 jobs"},
	{"title": "How to become a Finance Manager", "url": "https://blog.example.com/blog/finance-manager-career", "content": "A guide"},
}

func (f *fakeSearchAPI) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Query      string `json:"query"`
		MaxResults int    `json:"max_results"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	f.mu.Lock()
	f.queries = append(f.queries, body.Query)
	f.asked = append(f.asked, body.MaxResults)
	fail, ads, during := f.fail, f.ads, f.during
	f.mu.Unlock()
	if ads == nil {
		ads = fakeAds
	}
	if during != nil {
		during()
	}
	switch {
	case r.URL.Path != "/tavily/search":
		w.WriteHeader(http.StatusNotFound)
	case r.Header.Get("Authorization") != "Bearer "+searchKey:
		w.WriteHeader(http.StatusUnauthorized)
	case fail != 0:
		w.WriteHeader(fail)
	default:
		w.Header().Set("Content-Type", "application/json")
		data, _ := json.Marshal(map[string]any{"results": ads})
		_, _ = w.Write(data)
	}
}

func (f *fakeSearchAPI) failWith(status int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.fail = status
}

// answer sets what the stand-in finds (nil: fakeAds) and what it does
// while it answers (nil: nothing).
func (f *fakeSearchAPI) answer(ads []map[string]string, during func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ads, f.during = ads, during
}

// resultsAsked is how many results each search asked for.
func (f *fakeSearchAPI) resultsAsked() []int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]int{}, f.asked...)
}

func (f *fakeSearchAPI) searches() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string{}, f.queries...)
}

// searchApp is the API with internet search pointed at the stand-in, and its
// workers' log kept to check.
func searchApp(t *testing.T) (*testApp, *fakeSearchAPI, *syncBuffer) {
	t.Helper()
	fake := newFakeSearchAPI(t)
	a := newTestApp(t, map[string]string{"HP_AI_KEYS_SECRET": aiKeysSecret, "HP_LEADS_SEARCH_URL": fake.URL})
	logs := &syncBuffer{}
	a.deps.Logger = slog.New(slog.NewJSONHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	return a, fake, logs
}

// turnOnSearch saves Tavily with the test key and a cap.
func (a *testApp) turnOnSearch(owner string, monthlyCap int) {
	a.t.Helper()
	res := a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "tavily", "monthlyCap": monthlyCap, "apiKey": searchKey})
	if res.Status != http.StatusOK {
		a.t.Fatalf("saving the search settings: %d %s", res.Status, res.Body)
	}
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func mustNotHoldKey(t *testing.T, what, text string) {
	t.Helper()
	if strings.Contains(text, searchKey) || strings.Contains(text, searchKey[:12]) {
		t.Fatalf("%s holds the search key: %s", what, fmt.Sprint(len(text))+" bytes")
	}
}
