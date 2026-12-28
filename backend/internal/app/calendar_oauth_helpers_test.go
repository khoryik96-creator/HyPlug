package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

type calendarTestApps struct{}

func (calendarTestApps) MicrosoftApp(context.Context, pgx.Tx, string) (calendars.Application, error) {
	return calendars.Application{ClientID: "synthetic-client", ClientSecret: "synthetic-secret"}, nil
}

type outlookFixture struct {
	mu                          sync.Mutex
	events                      map[string]map[string]any
	creates, patches, refreshes int
	nextID                      int
	writeStatus                 int
	brokenPages                 bool
	pages                       func(r *http.Request, items []map[string]any) (page []map[string]any, next string) // the calendar given in pages
	hang                        bool                                                                               // the calendar is never given
	account                     string                                                                             // the signed-in Microsoft account ("synthetic-account" when empty)
	loseCreateAnswer            int                                                                                // creates whose event is stored but whose answer is lost (a 503)
	lastPatch                   map[string]any                                                                     // what the last change sent
	deleteStatus                int                                                                                // answer to deletes when not 0 (a broken or busy Outlook)
	trialJoinURL                string
	onWrite                     func()          // runs as Outlook takes a create or change, before it answers
	strictMatch                 bool            // a change or delete whose If-Match is not the event's changeKey is refused (412)
	outsideWindow               map[string]bool // events the calendar no longer lists, but their id still finds: moved outside the sync's window, or put in Deleted Items
	signInLasts                 int             // seconds the first sign-in lasts (1 when 0; a renewed one an hour)
	endsMidRead, signInEnded    bool            // the first sign-in ends after the first page of a calendar
	joinDetails                 bool            // as Outlook does, a Teams meeting's join details are written under its text, and it is no Teams meeting any more once they are gone
	dropsText, dropsPeople      bool            // a write is taken without its text, or without its people
	refusesRenewal              bool            // the sign-in has ended: it is not renewed until the person connects again
	config                      calendars.Config
}

func (f *outlookFixture) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	switch {
	case r.URL.Path == "/token":
		_ = r.ParseForm()
		expires, access := max(f.signInLasts, 1), "synthetic-access"
		if r.Form.Get("grant_type") == "refresh_token" {
			if f.refusesRenewal {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			f.refreshes++
			expires, access = 3600, "synthetic-access-renewed"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": access, "refresh_token": "synthetic-rotated-refresh", "token_type": "Bearer", "expires_in": expires, "scope": "Calendars.ReadWrite User.Read offline_access"})
	case r.URL.Path == "/me":
		_ = json.NewEncoder(w).Encode(map[string]string{"id": f.signedIn(), "mail": f.signedIn() + "@example.test"})
	case r.URL.Path == "/me/calendar":
		_, _ = w.Write([]byte(`{"id":"default","name":"Calendar","canEdit":true,"allowedOnlineMeetingProviders":["teamsForBusiness"]}`))
	case strings.HasSuffix(r.URL.Path, "/calendarView") && f.endsMidRead && r.URL.Query().Has("$skip") && r.Header.Get("Authorization") == "Bearer synthetic-access":
		f.signInEnded = true
		w.WriteHeader(http.StatusUnauthorized)
	case strings.HasSuffix(r.URL.Path, "/calendarView") && f.signInEnded && r.Header.Get("Authorization") == "Bearer synthetic-access":
		w.WriteHeader(http.StatusUnauthorized)
	case strings.HasSuffix(r.URL.Path, "/calendarView"):
		items := []map[string]any{}
		for _, e := range f.events {
			if accountOf(e) == f.signedIn() && !f.outsideWindow[fmt.Sprint(e["id"])] { // each account sees its own calendar
				items = append(items, answered(r, e))
			}
		}
		if f.hang {
			<-r.Context().Done()
			return
		}
		body := map[string]any{"value": items}
		if f.pages != nil {
			page, next := f.pages(r, items)
			body = map[string]any{"value": page, "@odata.nextLink": next}
		}
		if f.brokenPages {
			body["@odata.nextLink"] = "https://evil.test/steal"
		}
		_ = json.NewEncoder(w).Encode(body)
	case strings.HasSuffix(r.URL.Path, "/events") && r.Method == "POST":
		f.creates++
		if f.onWrite != nil {
			f.onWrite()
		}
		if f.writeStatus != 0 {
			w.WriteHeader(f.writeStatus)
			return
		}
		var e map[string]any
		_ = json.NewDecoder(r.Body).Decode(&e)
		for _, old := range f.events { // a mailbox keeps one event per transactionId
			if tx, _ := e["transactionId"].(string); tx != "" && old["transactionId"] == tx && accountOf(old) == f.signedIn() {
				_ = json.NewEncoder(w).Encode(answered(r, old))
				return
			}
		}
		f.nextID++
		id := "remote-" + time.Now().Format("150405.000000000")
		e["id"] = id
		e["changeKey"] = "v1"
		if e["showAs"] == nil { // as Outlook does, for an all-day event too
			e["showAs"] = "busy"
		}
		if f.trialJoinURL != "" && e["isOnlineMeeting"] == true {
			f.makeOnline(e)
		}
		f.loseParts(e)
		e["_account"] = f.signedIn()
		f.events[id] = e
		if f.loseCreateAnswer > 0 {
			f.loseCreateAnswer--
			w.WriteHeader(503) // stored, but the answer never arrives
			return
		}
		_ = json.NewEncoder(w).Encode(answered(r, e))
	case strings.Contains(r.URL.Path, "/events/"):
		id := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		e, ok := f.events[id]
		if !ok {
			w.WriteHeader(404)
			return
		}
		if match := r.Header.Get("If-Match"); f.strictMatch && r.Method != "GET" && match != "" && match != `W/"`+fmt.Sprint(e["changeKey"])+`"` {
			w.WriteHeader(http.StatusPreconditionFailed) // changed in Outlook since that version
			return
		}
		switch r.Method {
		case "DELETE":
			if f.deleteStatus != 0 {
				w.WriteHeader(f.deleteStatus)
				return
			}
			delete(f.events, id)
			w.WriteHeader(204)
			return
		case "PATCH":
			f.patches++
			if f.onWrite != nil {
				f.onWrite()
			}
			if f.writeStatus != 0 {
				w.WriteHeader(f.writeStatus)
				return
			}
			var patch map[string]any
			_ = json.NewDecoder(r.Body).Decode(&patch)
			f.lastPatch = patch
			for key, v := range patch {
				e[key] = v
			}
			if f.joinDetails && patch["body"] != nil && e["onlineMeeting"] != nil && !strings.Contains(bodyOf(e), f.trialJoinURL) {
				delete(e, "onlineMeeting")
				e["isOnlineMeeting"] = false
			}
			if f.joinDetails && patch["isOnlineMeeting"] == true && e["onlineMeeting"] == nil {
				f.makeOnline(e)
			}
			f.loseParts(e)
			if e["isDraft"] == true { // a change is sent to the people, with what was waiting there
				e["isDraft"] = false
			}
			e["changeKey"] = fmt.Sprintf("v%d", f.patches+1)
		}
		_ = json.NewEncoder(w).Encode(answered(r, e))
	default:
		w.WriteHeader(404)
	}
}

// accountOf is whose calendar an event is in (events a test seeds: the first account's).
func accountOf(e map[string]any) string {
	if a, _ := e["_account"].(string); a != "" {
		return a
	}
	return "synthetic-account"
}

// signedIn is the account the fixture's tokens belong to (callers hold f.mu).
func (f *outlookFixture) signedIn() string {
	if f.account == "" {
		return "synthetic-account"
	}
	return f.account
}
func setupOutlook(t *testing.T, a *testApp) *outlookFixture {
	t.Helper()
	f := &outlookFixture{events: map[string]map[string]any{}}
	server := httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(server.Close)
	f.config = calendars.Config{KeysSecret: []byte("synthetic-calendar-key-01234567890123456789"), PublicURL: "http://app.test", HTTP: server.Client(), Provider: calendars.Provider{AuthorizeURL: server.URL + "/authorize", TokenURL: server.URL + "/token", GraphURL: server.URL}}
	a.modules.Calendars.ConnectOutlookWith(calendars.Deps{Apps: calendarTestApps{}}, f.config)
	return f
}
func outlookTicket(t *testing.T, a *testApp, token string) string {
	t.Helper()
	r := a.request("POST", "/v1/calendar/authorize", token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var authorization struct{ Url string }
	r.JSON(&authorization)
	target, err := url.Parse(authorization.Url)
	require.NoError(t, err)
	assert.Contains(t, target.Query().Get("scope"), "Calendars.ReadWrite")
	assert.NotContains(t, target.Query().Get("scope"), "Mail.")
	r = a.request("GET", "/v1/calendar/callback?"+url.Values{"state": {target.Query().Get("state")}, "code": {"synthetic-code"}}.Encode(), "", nil)
	require.Equal(t, 303, r.Status)
	assert.Equal(t, "no-store", r.Header.Get("Cache-Control"))
	assert.Equal(t, "no-referrer", r.Header.Get("Referrer-Policy"))
	redirect, err := url.Parse(r.Header.Get("Location"))
	require.NoError(t, err)
	parts := strings.SplitN(redirect.Fragment, "?", 2)
	require.Len(t, parts, 2)
	params, err := url.ParseQuery(parts[1])
	require.NoError(t, err)
	return params.Get("ticket")
}
func connectOutlook(t *testing.T, a *testApp, token string) {
	t.Helper()
	ticket := outlookTicket(t, a, token)
	r := a.request("POST", "/v1/calendar/complete", token, map[string]any{"ticket": ticket})
	require.Equal(t, 200, r.Status, "%s", r.Body)
}
func refreshOutlook(t *testing.T, a *testApp, token, tenant string) {
	t.Helper()
	r := a.request("POST", "/v1/calendar/refresh", token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	runCoreJobsUntilIdle(t, a, tenant)
}
func calendarEventState(t *testing.T, id string) (version int, status string) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), "SELECT version,sync_status FROM calendar_event WHERE id=$1", id).Scan(&version, &status))
	return
}

// runPostponedCalendarJobs makes the tenant's postponed jobs due (a retry an
// Outlook error put off) and runs the queue until it is idle.
func runPostponedCalendarJobs(t *testing.T, a *testApp, tenant string) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND status = 'pending'`, tenant)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant)
}

// teamsBlock is what Outlook writes under the text of a Teams meeting (its
// join link in the middle), between two lines of underscores.
const (
	underscores = "________________________________________________________________________________"
	teamsBlock  = `<div style="width:100%; height:20px"><span style="white-space:nowrap; opacity:.36">` + underscores + `</span> </div>` +
		`<div class="me-email-text" lang="en-US" style="font-family:'Segoe UI',sans-serif"><div style="margin-top:24px"><span style="font-size:24px">Microsoft Teams meeting</span> </div>` +
		`<div><b>Join on your computer or mobile app</b></div><a class="me-email-headline" href="JOIN" target="_blank">Click here to join the meeting</a></div>` +
		`<div style="width:100%; height:20px"><span style="white-space:nowrap; opacity:.36">` + underscores + `</span> </div>`
)

// makeOnline makes e a Teams meeting (callers hold f.mu).
func (f *outlookFixture) makeOnline(e map[string]any) {
	e["onlineMeeting"] = map[string]string{"joinUrl": f.trialJoinURL}
	if !f.joinDetails {
		return
	}
	e["isOnlineMeeting"] = true
	e["body"] = map[string]any{"contentType": "html", "content": "<html><head></head><body>" + htmlOf(e) + strings.Replace(teamsBlock, "JOIN", f.trialJoinURL, 1) + "</body></html>"}
}

// loseParts is an Outlook that takes a write but not all of it (callers hold f.mu).
func (f *outlookFixture) loseParts(e map[string]any) {
	if f.dropsText {
		e["body"] = map[string]any{"contentType": "html", "content": "<html><body></body></html>"}
	}
	if f.dropsPeople {
		e["attendees"] = []any{}
	}
}

func bodyOf(e map[string]any) string {
	body, _ := e["body"].(map[string]any)
	content, _ := body["content"].(string)
	return content
}

// htmlOf is an event's text as HTML, whichever way it was sent.
func htmlOf(e map[string]any) string {
	body, _ := e["body"].(map[string]any)
	if body["contentType"] == "html" {
		return bodyOf(e)
	}
	return strings.ReplaceAll(html.EscapeString(bodyOf(e)), "\n", "<br>")
}

var (
	tagRe    = regexp.MustCompile(`<[^>]*>`)
	anchorRe = regexp.MustCompile(`<a [^>]*href="([^"]*)"[^>]*>(.*?)</a>`)
)

// answered is an event as Outlook answers it: with Prefer
// outlook.body-content-type="text", an HTML body comes back as its text (the
// event keeps what was sent, for the tests to read), with "html" a plain one as HTML.
func answered(r *http.Request, e map[string]any) map[string]any {
	body, _ := e["body"].(map[string]any)
	prefer := r.Header.Get("Prefer")
	asText := strings.Contains(prefer, `body-content-type="text"`)
	if body == nil || body["contentType"] == "html" && !asText || body["contentType"] != "html" && !strings.Contains(prefer, `body-content-type="html"`) {
		return e
	}
	out := make(map[string]any, len(e))
	for k, v := range e {
		out[k] = v
	}
	if !asText {
		out["body"] = map[string]any{"contentType": "html", "content": "<html><body>" + htmlOf(e) + "</body></html>"}
		return out
	}
	// A link's address is written after it in angle brackets.
	content := anchorRe.ReplaceAllString(bodyOf(e), "$2\x01$1\x02")
	text := tagRe.ReplaceAllString(strings.NewReplacer("</p>", "\n", "<br>", "\n", "</li>", "\n", "</div>", "\n", "<div", "\n<div").Replace(content), "")
	text = html.UnescapeString(strings.NewReplacer("\x01", "<", "\x02", ">").Replace(text))
	out["body"] = map[string]any{"contentType": "text", "content": strings.TrimSpace(text)}
	return out
}
