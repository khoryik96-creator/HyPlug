package app_test

import (
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// outlookSearchMail is the Outlook fixture whose mailbox Microsoft searches
// ($search), in pages of 50. Its mail is corpus's, or what a test gives it.
type outlookSearchMail struct {
	outlookMailFixture
	lock     sync.Mutex
	status   int               // the search's answer when not 200
	refuses  func(string) bool // the searches answered with 400
	held     chan struct{}     // a search is answered once it is closed
	searches []string
	paths    []string
	mail     []searchableMail
}

type searchableMail struct {
	item map[string]any
	text string // what $search looks in: the text, subject, names and addresses
}

// searchTerm is a term of Microsoft's search language: a phrase in quotes or a
// word, in one property or anywhere.
var searchTerm = regexp.MustCompile(`(?:(\w+):)?(?:"([^"]*)"|(\S+))`)

// finds is whether Microsoft's $search finds a mail: each of its terms is a
// word (or words together) of its text, or of the property named.
func (m searchableMail) finds(search string) bool {
	plain := func(s string) string {
		return " " + strings.Join(strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) }), " ") + " "
	}
	people, _ := json.Marshal([]any{m.item["from"], m.item["toRecipients"], m.item["ccRecipients"]})
	search = strings.ReplaceAll(strings.TrimSuffix(strings.TrimPrefix(search, `"`), `"`), `\"`, `"`)
	for _, term := range searchTerm.FindAllStringSubmatch(search, -1) {
		in := m.text
		switch term[1] {
		case "subject":
			in, _ = m.item["subject"].(string)
		case "participants":
			in = string(people)
		}
		if term[3] != "AND" && !strings.Contains(plain(in), plain(term[2]+term[3])) {
			return false
		}
	}
	return true
}

func mailPerson(name, address string) map[string]any {
	return map[string]any{"emailAddress": map[string]string{"name": name, "address": address}}
}

// corpus is the mail Microsoft searches, newest first as it lists hits: the
// synced message, then 110 newer hits in a folder HyPlug does not sync (two
// full pages and more), then the old sent email: it is older than HyPlug's
// copy, and only its text and its recipient's name find it.
func (f *outlookSearchMail) corpus(now time.Time) []searchableMail {
	if f.mail != nil {
		return f.mail
	}
	sentAt := now.AddDate(0, 0, -200) // before the 90 days HyPlug's copy holds
	person := mailPerson
	var elsewhere []searchableMail
	for i := range 110 {
		at := now.AddDate(0, 0, -100).Add(-time.Duration(i) * time.Minute)
		elsewhere = append(elsewhere, searchableMail{text: "Offer letter copy onboarding checklist Daniel Tan daniel.tan@example.com", item: map[string]any{
			"id": "remote-elsewhere-" + strconv.Itoa(i), "parentFolderId": "not-synced", "conversationId": "thread-elsewhere", "subject": "Offer letter (copy)",
			"from": person("Recruiter", "recruiter@example.test"), "receivedDateTime": at, "lastModifiedDateTime": at,
		}})
	}
	return append(append([]searchableMail{
		{text: "Availability for the interview I can make Tuesday. Nadia Rahman nadia@example.test", item: map[string]any{
			"id": "remote-message", "parentFolderId": "inbox", "conversationId": "thread-one", "subject": "Availability for the interview",
			"from": person("Nadia Rahman", "nadia@example.test"), "toRecipients": []any{person("Recruiter", "recruiter@example.test")},
			"receivedDateTime": now.Add(-time.Hour), "lastModifiedDateTime": now.Add(-time.Hour), "isRead": true, "hasAttachments": true,
		}},
	}, elsewhere...), searchableMail{text: "Offer letter Please bring the onboarding checklist on Monday. Daniel Tan daniel.tan@example.com", item: map[string]any{
		"id": "remote-sent-old", "parentFolderId": "sentitems", "conversationId": "thread-offer", "subject": "Offer letter",
		"from": person("Recruiter", "recruiter@example.test"), "toRecipients": []any{person("Daniel Tan", "daniel.tan@example.com")},
		"receivedDateTime": sentAt, "lastModifiedDateTime": sentAt, "isRead": true, "webLink": "https://outlook.office.com/mail/sent-old",
	}})
}

func (f *outlookSearchMail) serve(w http.ResponseWriter, r *http.Request) {
	search := r.URL.Query().Get("$search")
	if search == "" {
		if r.URL.Path == "/me/messages/remote-sent-old" && r.Method == http.MethodGet {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"body":         map[string]string{"contentType": "html", "content": "<p>Please bring the onboarding checklist on Monday.</p>"},
				"from":         map[string]any{"emailAddress": map[string]string{"name": "Recruiter", "address": "recruiter@example.test"}},
				"toRecipients": []any{map[string]any{"emailAddress": map[string]string{"name": "Daniel Tan", "address": "daniel.tan@example.com"}}},
			})
			return
		}
		f.outlookMailFixture.serve(w, r)
		return
	}
	f.lock.Lock()
	f.searches = append(f.searches, search)
	f.paths = append(f.paths, r.URL.Path)
	status := f.status
	if status == 0 && f.refuses != nil && f.refuses(search) {
		status = http.StatusBadRequest
	}
	f.lock.Unlock()
	if f.held != nil {
		select {
		case <-f.held:
		case <-r.Context().Done():
			return
		}
	}
	if status != 0 {
		w.Header().Set("Retry-After", "120")
		w.WriteHeader(status)
		return
	}
	if !r.URL.Query().Has("$skiptoken") && !strings.Contains(r.URL.Query().Get("$select"), "toRecipients") {
		w.WriteHeader(http.StatusBadRequest) // the fields HyPlug keeps of a message
		return
	}
	if r.URL.Query().Has("$orderby") {
		w.WriteHeader(http.StatusBadRequest) // as Microsoft: $search takes no $orderby
		return
	}
	folder := ""
	if parts := strings.Split(r.URL.Path, "/"); len(parts) == 5 && parts[2] == "mailFolders" {
		folder = parts[3]
	}
	var hits []any
	for _, m := range f.corpus(time.Now().UTC().Truncate(time.Millisecond)) {
		if m.finds(search) && (folder == "" || m.item["parentFolderId"] == folder) {
			if folder != "" {
				// Asked of one folder, Microsoft may leave out the folder each hit is in.
				m.item = maps.Clone(m.item)
				delete(m.item, "parentFolderId")
			}
			hits = append(hits, m.item)
		}
	}
	const size = 50 // as Microsoft's pages
	skip, _ := strconv.Atoi(r.URL.Query().Get("$skiptoken"))
	page := map[string]any{"value": []any{}}
	if skip < len(hits) {
		page["value"] = hits[skip:min(skip+size, len(hits))]
	}
	if skip+size < len(hits) {
		next := url.Values{"$search": {search}, "$skiptoken": {strconv.Itoa(skip + size)}}
		page["@odata.nextLink"] = "http://" + r.Host + r.URL.Path + "?" + next.Encode()
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(page)
}

func (f *outlookSearchMail) asked() (searches, paths []string) {
	f.lock.Lock()
	defer f.lock.Unlock()
	return append([]string(nil), f.searches...), append([]string(nil), f.paths...)
}

// forget starts what asked says anew.
func (f *outlookSearchMail) forget() {
	f.lock.Lock()
	defer f.lock.Unlock()
	f.searches, f.paths = nil, nil
}

func (f *outlookSearchMail) answer(status int) {
	f.lock.Lock()
	defer f.lock.Unlock()
	f.status = status
}

func TestOutlookSearchFindsWhatOutlookFinds(t *testing.T) {
	t.Parallel()
	logs := &syncBuffer{}
	a := newLoggedTestApp(t, io.MultiWriter(logs, testLogWriter{t}), map[string]string{"HP_LOG_LEVEL": "debug"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, coworker := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	f := &outlookSearchMail{outlookMailFixture: outlookMailFixture{folder: "inbox"}}
	connectTestOutlook(t, a, token, http.HandlerFunc(f.serve))
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	list := func(bearer string, query url.Values) api.OutlookMailPage {
		t.Helper()
		r := a.request("GET", "/v1/outlook/mail?"+query.Encode(), bearer, nil)
		require.Equal(t, 200, r.Status, "%s", r.Body)
		var page api.OutlookMailPage
		r.JSON(&page)
		return page
	}
	note := func(page api.OutlookMailPage) string {
		value, _ := page.SearchNote.Get() // "" when null
		return value
	}
	subjects := func(page api.OutlookMailPage) []string {
		out := []string{}
		for _, item := range page.Items {
			out = append(out, item.Subject)
		}
		return out
	}
	mail := list(token, nil)
	require.Equal(t, []string{"Availability for the interview"}, subjects(mail), "the copy holds the last 90 days only")
	folders := map[string]string{}
	for _, folder := range mail.Folders {
		folders[folder.Kind] = folder.Id
	}

	// A word in an email's text: Outlook finds it, though the email is older
	// than HyPlug's copy; it is kept (without its text) so it opens.
	found := list(token, url.Values{"search": {"onboarding checklist"}})
	require.Equal(t, []string{"Offer letter"}, subjects(found), "the hits in a folder HyPlug does not sync are left out")
	assert.True(t, found.SearchNote.IsNull(), "Outlook answered: no note")
	hit := found.Items[0]
	assert.Equal(t, folders["sentitems"], hit.FolderId)
	assert.Equal(t, []string{"recruiter@example.test", "daniel.tan@example.com"}, hit.Participants)
	searches, paths := f.asked()
	phrase, words := `"\"onboarding checklist\""`, `"onboarding checklist"`
	assert.ElementsMatch(t, []string{
		`"subject:onboarding AND subject:checklist"`, `"participants:onboarding AND participants:checklist"`,
		phrase, phrase, phrase, words, words, words,
	}, searches, "Outlook's pages are read on while the hits HyPlug can show are fewer than a page of the list")
	assert.Equal(t, []string{"/me/messages"}, slices.Compact(paths), "every folder")
	r := a.request("GET", "/v1/outlook/messages/"+hit.Id, token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var body api.OutlookMessageBody
	r.JSON(&body)
	assert.Contains(t, body.Text, "Please bring the onboarding checklist on Monday.")
	var stored int
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(),
		"SELECT count(*) FROM email_outlook_message m WHERE m.tenant_id=$1 AND row_to_json(m)::text LIKE '%onboarding%'", tenant.ID).Scan(&stored))
	assert.Zero(t, stored, "an email's text is never kept")

	// Mail kept only from a search (the sync does not follow mail that old)
	// shows in searches and its thread, never in its folder's list.
	assert.Empty(t, list(token, url.Values{"folder": {folders["sentitems"]}}).Items)
	assert.Equal(t, []string{"Offer letter"}, subjects(list(token, url.Values{"conversation": {hit.Conversation}})))
	// It is let go a week after a search last found it.
	_, err := testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_message SET search_hit_at=now()-interval '8 days' WHERE tenant_id=$1 AND remote_id='remote-sent-old'", tenant.ID)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at=now()-interval '1 minute', last_sync_at=now()-interval '1 minute', ran_at=now()-interval '1 minute' WHERE tenant_id=$1", tenant.ID)
	require.NoError(t, err)
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, 404, a.request("GET", "/v1/outlook/messages/"+hit.Id, token, nil).Status)
	// Mail the sync keeps is left to the sync: a search does not touch it.
	_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_message SET is_read=false WHERE tenant_id=$1 AND remote_id='remote-message'", tenant.ID)
	require.NoError(t, err)
	assert.False(t, list(token, url.Values{"search": {"tuesday"}}).Items[0].IsRead)

	// The name of someone written to, on a sent email: the sender is the
	// recruiter, and HyPlug keeps only the recipients' addresses.
	assert.Equal(t, []string{"Offer letter"}, subjects(list(token, url.Values{"search": {"Daniel Tan"}})))
	assert.Empty(t, list(coworker, url.Values{"search": {"Daniel Tan"}}).Items, "only your own mailbox")

	// Within one folder, Outlook is asked about that folder alone; quotes typed are escaped.
	f.forget()
	inbox := list(token, url.Values{"search": {"tuesday"}, "folder": {folders["inbox"]}})
	assert.Equal(t, []string{"Availability for the interview"}, subjects(inbox))
	assert.Empty(t, list(token, url.Values{"search": {"onboarding"}, "folder": {folders["inbox"]}}).Items)
	_, paths = f.asked()
	assert.Equal(t, []string{"/me/mailFolders/inbox/messages"}, slices.Compact(paths))
	list(token, url.Values{"search": {`"Offer" letter`}})
	searches, _ = f.asked()
	assert.Contains(t, searches, `"\"offer\" letter"`)

	// Outlook not answering: HyPlug's copy alone, part of an address found
	// there, and a note says so.
	f.answer(http.StatusInternalServerError)
	partial := list(token, url.Values{"search": {"nadia@exam"}})
	assert.Equal(t, []string{"Availability for the interview"}, subjects(partial), "part of an address")
	assert.Equal(t, "Searched HyPlug's copy only: Outlook did not answer.", note(partial))
	assert.Equal(t, []string{"Availability for the interview"}, subjects(list(token, url.Values{"search": {"NADIA@EXAMPLE.T"}})))

	// Asked to wait: HyPlug waits as Microsoft asked, searching its copy
	// meanwhile without asking again.
	f.answer(http.StatusTooManyRequests)
	assert.NotEmpty(t, note(list(token, url.Values{"search": {"Daniel"}})))
	before, _ := f.asked()
	waited := list(token, url.Values{"search": {"Daniel"}})
	after, _ := f.asked()
	assert.Len(t, after, len(before), "not asked again before Microsoft's wait is over")
	assert.Equal(t, []string{"Offer letter"}, subjects(waited), "what an earlier search kept is in the copy")
	assert.NotEmpty(t, note(waited))

	// The words searched are never logged; why Outlook failed is.
	written := logs.String()
	assert.Contains(t, written, "search in Outlook failed")
	assert.Contains(t, written, `"status":500`)
	for _, term := range []string{"onboarding", "Daniel Tan", `"nadia@exam"`, "nadia%40exam", "tuesday", "NADIA@EXAMPLE.T", "search="} {
		assert.NotContains(t, written, term)
	}
}
