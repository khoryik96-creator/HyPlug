package leads

// Internet search for job ads: the search APIs a company can choose, each
// asked for one query and its answer read as WebHits (CV Studio's
// _lead_search_tavily and _lead_search_serpapi, cvstudio_lead_search.py, and
// Brave Search and Serper the same way). Only the API is called: HyPlug never
// reads the pages found. Errors never carry the key (SerpAPI takes it in the
// address, so a failed request's address is never part of the error).

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Search providers (LeadSearchProvider in the contract).
const (
	SearchOff     = "off"
	SearchFree    = "free"
	SearchTavily  = "tavily"
	SearchBrave   = "brave"
	SearchSerpAPI = "serpapi"
	SearchSerper  = "serper"
)

// SearchAPIs are the providers searched with a key of the company's own.
var SearchAPIs = []string{SearchTavily, SearchBrave, SearchSerpAPI, SearchSerper}

// searchCallTimeout is how long one search may take (CV Studio's 16 s).
const searchCallTimeout = 16 * time.Second

// maxSearchAnswer is the most of an answer read.
const maxSearchAnswer = 4 << 20

// endpoints are the providers' own addresses.
var endpoints = map[string]string{
	SearchTavily:  "https://api.tavily.com/search",
	SearchBrave:   "https://api.search.brave.com/res/v1/web/search",
	SearchSerpAPI: "https://serpapi.com/search.json",
	SearchSerper:  "https://google.serper.dev/search",
}

// WebHit is one result of an internet search, as the provider gave it.
type WebHit struct {
	Title, URL, Snippet, Published string
	Company, Location              string // when the provider names them (SerpAPI's Google Jobs)
	Query                          string // the query that found it
}

// SearchClient calls the search APIs. BaseURL (tests and local checks only:
// HP_LEADS_SEARCH_URL) sends every search to <BaseURL>/<provider>/... instead.
type SearchClient struct {
	HTTP    *http.Client
	BaseURL string
}

func (c SearchClient) endpoint(provider string) string {
	if c.BaseURL == "" {
		return endpoints[provider]
	}
	u, _ := url.Parse(endpoints[provider])
	return strings.TrimRight(c.BaseURL, "/") + "/" + provider + u.Path
}

// ProviderError is why a search failed, in words that never hold the key.
// Fatal: every search would fail the same way (the key refused, the
// account's searches used up): the searches still to make are not made.
type ProviderError struct {
	Message string
	Fatal   bool
}

// IsFatal reports whether err is a provider's failure that every search would meet.
func IsFatal(err error) bool {
	var pe *ProviderError
	return errors.As(err, &pe) && pe.Fatal
}

func (e *ProviderError) Error() string { return e.Message }

var providerNames = map[string]string{SearchTavily: "Tavily", SearchBrave: "Brave Search", SearchSerpAPI: "SerpAPI", SearchSerper: "Serper"}

// ProviderName is a provider as people call it.
func ProviderName(p string) string {
	if n, ok := providerNames[p]; ok {
		return n
	}
	return p
}

// Again is asked before a provider makes a second paid search for one
// query (SerpAPI's Google results after Google Jobs gave none): false, and
// it is not made. nil: always made.
type Again func() bool

// Search asks provider for one query, at most n results.
func (c SearchClient) Search(ctx context.Context, provider, key, query string, n int, again Again) ([]WebHit, error) {
	ctx, cancel := context.WithTimeout(ctx, searchCallTimeout)
	defer cancel()
	switch provider {
	case SearchTavily:
		return c.tavily(ctx, key, query, n)
	case SearchBrave:
		return c.brave(ctx, key, query, n)
	case SearchSerpAPI:
		return c.serpapi(ctx, key, query, n, again)
	case SearchSerper:
		return c.serper(ctx, key, query, n)
	}
	return nil, &ProviderError{Message: "no internet search provider is chosen"}
}

// call sends one request and reads its JSON answer into out.
func (c SearchClient) call(ctx context.Context, provider string, req *http.Request, out any) error {
	name := ProviderName(provider)
	req.Header.Set("Accept", "application/json")
	// #nosec G704 -- the host is a fixed provider endpoint (or HP_LEADS_SEARCH_URL, refused in production); only the query string varies.
	resp, err := c.HTTP.Do(req.WithContext(ctx))
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return &ProviderError{Message: name + " did not answer in time"}
		}
		return &ProviderError{Message: name + " could not be reached"} // never err: its address may hold the key
	}
	defer func() { _ = resp.Body.Close() }()
	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return &ProviderError{Message: name + " refused the API key (check it in Settings › Integrations)", Fatal: true}
	case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusPaymentRequired:
		return &ProviderError{Message: name + " says the account's searches are used up for now", Fatal: true}
	case resp.StatusCode >= 300:
		return &ProviderError{Message: fmt.Sprintf("%s answered with an error (HTTP %d)", name, resp.StatusCode)}
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxSearchAnswer)).Decode(out); err != nil {
		return &ProviderError{Message: name + " gave an answer that could not be read"}
	}
	return nil
}

func jsonRequest(method, address string, body any) (*http.Request, error) {
	data, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(method, address, bytes.NewReader(data)) //nolint:noctx // the context is set in call
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	return req, nil
}

func (c SearchClient) tavily(ctx context.Context, key, query string, n int) ([]WebHit, error) {
	req, err := jsonRequest(http.MethodPost, c.endpoint(SearchTavily), map[string]any{
		"query": query, "search_depth": "basic", "max_results": min(max(n, 1), 10), "include_answer": false, "include_raw_content": false,
	})
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	var answer struct {
		Results []struct {
			Title, URL, Content, Snippet string
			PublishedDate                string `json:"published_date"`
		} `json:"results"`
	}
	if err := c.call(ctx, SearchTavily, req, &answer); err != nil {
		return nil, err
	}
	out := make([]WebHit, 0, len(answer.Results))
	for _, r := range answer.Results {
		out = append(out, WebHit{Title: r.Title, URL: r.URL, Snippet: firstNonEmpty(r.Content, r.Snippet), Published: r.PublishedDate, Query: query})
	}
	return out, nil
}

func (c SearchClient) brave(ctx context.Context, key, query string, n int) ([]WebHit, error) {
	address := c.endpoint(SearchBrave) + "?" + url.Values{"q": {query}, "count": {fmt.Sprint(min(max(n, 1), 20))}}.Encode()
	req, err := http.NewRequest(http.MethodGet, address, nil) //nolint:noctx // the context is set in call
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Subscription-Token", key)
	var answer struct {
		Web struct {
			Results []struct {
				Title, URL, Description, Age string
				PageAge                      string `json:"page_age"`
			} `json:"results"`
		} `json:"web"`
	}
	if err := c.call(ctx, SearchBrave, req, &answer); err != nil {
		return nil, err
	}
	out := make([]WebHit, 0, len(answer.Web.Results))
	for _, r := range answer.Web.Results {
		out = append(out, WebHit{Title: plainText(r.Title), URL: r.URL, Snippet: plainText(r.Description), Published: firstNonEmpty(r.PageAge, r.Age), Query: query})
	}
	return out, nil
}

func (c SearchClient) serper(ctx context.Context, key, query string, n int) ([]WebHit, error) {
	req, err := jsonRequest(http.MethodPost, c.endpoint(SearchSerper), map[string]any{"q": query, "num": min(max(n, 1), 10)})
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-API-KEY", key)
	var answer struct {
		Organic []struct{ Title, Link, Snippet, Date string } `json:"organic"`
	}
	if err := c.call(ctx, SearchSerper, req, &answer); err != nil {
		return nil, err
	}
	out := make([]WebHit, 0, len(answer.Organic))
	for _, r := range answer.Organic {
		out = append(out, WebHit{Title: r.Title, URL: r.Link, Snippet: r.Snippet, Published: r.Date, Query: query})
	}
	return out, nil
}

var siteOperator = regexp.MustCompile(`(?i)\bsite:`)

// serpapi searches Google Jobs first (a query naming no site), with Google's
// own results when it gives none or fails (SerpAPI bills a second search:
// again is asked first); a query for one site goes to Google's results,
// which keep the site (Google Jobs drops it).
func (c SearchClient) serpapi(ctx context.Context, key, query string, n int, again Again) ([]WebHit, error) {
	if !siteOperator.MatchString(query) {
		hits, err := c.googleJobs(ctx, key, query)
		switch {
		case IsFatal(err):
			return nil, err // Google's results would fail the same way
		case err == nil && len(hits) > 0:
			return hits, nil
		case again != nil && !again():
			return hits, err
		}
	}
	params := url.Values{"engine": {"google"}, "q": {query}, "api_key": {key}, "num": {fmt.Sprint(min(max(n, 1), 10))}}
	req, err := http.NewRequest(http.MethodGet, c.endpoint(SearchSerpAPI)+"?"+params.Encode(), nil) //nolint:noctx // the context is set in call
	if err != nil {
		return nil, errors.New("SerpAPI: the search could not be made")
	}
	var answer struct {
		Organic []struct{ Title, Link, URL, Snippet, Date string } `json:"organic_results"`
	}
	if err := c.call(ctx, SearchSerpAPI, req, &answer); err != nil {
		return nil, err
	}
	out := make([]WebHit, 0, len(answer.Organic))
	for _, r := range answer.Organic {
		out = append(out, WebHit{Title: r.Title, URL: firstNonEmpty(r.Link, r.URL), Snippet: r.Snippet, Published: r.Date, Query: query})
	}
	return out, nil
}

func (c SearchClient) googleJobs(ctx context.Context, key, query string) ([]WebHit, error) {
	q := GoogleJobsQuery(query)
	params := url.Values{"engine": {"google_jobs"}, "q": {q}, "api_key": {key}, "hl": {"en"}}
	req, err := http.NewRequest(http.MethodGet, c.endpoint(SearchSerpAPI)+"?"+params.Encode(), nil) //nolint:noctx // the context is set in call
	if err != nil {
		return nil, errors.New("SerpAPI: the search could not be made")
	}
	type link struct{ Title, Link string }
	var answer struct {
		Jobs []struct {
			Title, Description, Location, Via string
			CompanyName                       string `json:"company_name"`
			ApplyOptions                      []link `json:"apply_options"`
			RelatedLinks                      []link `json:"related_links"`
			Detected                          struct {
				PostedAt string `json:"posted_at"`
			} `json:"detected_extensions"`
		} `json:"jobs_results"`
	}
	if err := c.call(ctx, SearchSerpAPI, req, &answer); err != nil {
		return nil, err
	}
	out := make([]WebHit, 0, len(answer.Jobs))
	for _, r := range answer.Jobs {
		// The employer's or a job site's own page for the ad, never Google's.
		apply := ""
		for _, o := range r.ApplyOptions {
			host := strings.ToLower(urlHost(o.Link))
			if !httpAddress.MatchString(o.Link) || strings.Contains(host, "google.") || strings.Contains(host, "serpapi") {
				continue
			}
			if IsDirectAd(o.Link) {
				apply = o.Link
				break
			}
			if apply == "" {
				apply = o.Link
			}
		}
		if apply == "" {
			for _, o := range r.RelatedLinks {
				if httpAddress.MatchString(o.Link) {
					apply = o.Link
					break
				}
			}
		}
		out = append(out, WebHit{Title: r.Title, URL: apply, Snippet: r.Description, Published: r.Detected.PostedAt,
			Company: r.CompanyName, Location: r.Location, Query: q})
	}
	return out, nil
}

var (
	negativeTerm = regexp.MustCompile(`(^|\s)-\S+`)
	orWord       = regexp.MustCompile(`\bOR\b`)
)

// GoogleJobsQuery is a query as Google Jobs takes it best: plain role and
// place words, no site:, OR, negative words or quotes, with "jobs".
func GoogleJobsQuery(query string) string {
	q := siteOperator.ReplaceAllString(query, "site:")
	words := []string{}
	for _, w := range strings.Fields(q) {
		if !strings.HasPrefix(strings.ToLower(w), "site:") {
			words = append(words, w)
		}
	}
	q = negativeTerm.ReplaceAllString(orWord.ReplaceAllString(strings.Join(words, " "), " "), " ")
	q = squeeze(strings.ReplaceAll(q, `"`, " "))
	if l := " " + strings.ToLower(q); !strings.Contains(l, " job") {
		q += " jobs"
	}
	return head(q, 220)
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v = strings.TrimSpace(v); v != "" {
			return v
		}
	}
	return ""
}

var tags = regexp.MustCompile(`<[^>]*>`)

// plainText takes out the markup some providers put in (Brave's <strong>).
func plainText(s string) string {
	return squeeze(htmlUnescape(tags.ReplaceAllString(s, "")))
}
