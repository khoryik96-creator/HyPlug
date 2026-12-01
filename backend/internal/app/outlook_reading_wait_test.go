package app_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Opening an email, and its attachments, never waits for the mailbox's sync:
// the sync keeps the mailbox to itself while it fetches from Microsoft (up to
// 45 seconds), and reading a message used to wait for it each time.
func TestAnEmailOpensWhileTheMailboxSyncs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	user := tenant.Users[api.RoleRecruiter]
	f := &outlookMailFixture{folder: "inbox", flag: "flagged"}
	connectTestOutlook(t, a, user.Token, richOutlookMail(t, f))
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", user.Token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var mail api.OutlookMailPage
	a.request("GET", "/v1/outlook/mail", user.Token, nil).JSON(&mail)
	require.Len(t, mail.Items, 1)
	id := mail.Items[0].Id

	// A sync in progress: it holds the mailbox's lock (as outlook_sync.go does).
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	syncing, err := conn.Begin(ctx)
	require.NoError(t, err)
	_, err = syncing.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))", tenant.ID, user.ID)
	require.NoError(t, err)
	released := time.AfterFunc(8*time.Second, func() { _ = syncing.Rollback(ctx) })
	defer func() { released.Stop(); _ = syncing.Rollback(ctx) }()

	for _, path := range []string{"/v1/outlook/messages/" + id, "/v1/outlook/messages/" + id + "/attachments"} {
		started := time.Now()
		res := a.request(http.MethodGet, path, user.Token, nil)
		assert.Equal(t, http.StatusOK, res.Status, "%s: %s", path, res.Body)
		assert.Less(t, time.Since(started), 3*time.Second, "%s waited for the sync", path)
	}
}

// A signature's pictures (logo, banner, icons) are fetched from Outlook
// several at once, not one after another.
func TestAMessagesPicturesLoadTogether(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := &outlookMailFixture{folder: "inbox", flag: "flagged"}
	var mu sync.Mutex
	now, most := 0, 0
	pictures := []string{"logo", "banner", "icon-in", "icon-x"}
	connectTestOutlook(t, a, token, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		write := func(v any) { w.Header().Set("Content-Type", "application/json"); _ = json.NewEncoder(w).Encode(v) }
		switch {
		case r.URL.Path == "/me/messages/remote-message" && r.Method == http.MethodGet:
			html := "<p>Hi</p>"
			for _, p := range pictures {
				html += `<img src="cid:` + p + `@sig" alt="` + p + `">`
			}
			write(map[string]any{"body": map[string]string{"contentType": "html", "content": html}})
		case r.URL.Path == "/me/messages/remote-message/attachments":
			list := []any{}
			for _, p := range pictures {
				list = append(list, map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": p, "name": p + ".png", "isInline": true, "size": len(outlookLogo), "contentType": "image/png"})
			}
			write(map[string]any{"value": list})
		case strings.HasPrefix(r.URL.Path, "/me/messages/remote-message/attachments/"):
			mu.Lock()
			now++
			most = max(most, now)
			mu.Unlock()
			time.Sleep(150 * time.Millisecond)
			mu.Lock()
			now--
			mu.Unlock()
			id := strings.TrimPrefix(r.URL.Path, "/me/messages/remote-message/attachments/")
			write(map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": id, "contentId": id + "@sig",
				"contentType": "image/png", "contentBytes": base64.StdEncoding.EncodeToString(outlookLogo)})
		default:
			f.serve(w, r)
		}
	}))
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var mail api.OutlookMailPage
	a.request("GET", "/v1/outlook/mail", token, nil).JSON(&mail)
	require.Len(t, mail.Items, 1)
	var body api.OutlookMessageBody
	a.request(http.MethodGet, "/v1/outlook/messages/"+mail.Items[0].Id, token, nil).JSON(&body)
	html := body.Html.MustGet()
	for _, p := range pictures {
		assert.Contains(t, html, `alt="`+p+`"`)
	}
	assert.Equal(t, len(pictures), strings.Count(html, "data:image/png;base64,"), "every picture shown")
	mu.Lock()
	defer mu.Unlock()
	assert.Greater(t, most, 1, "fetched together")
}

// A picture Outlook is too busy to give is asked for once more; the fetching
// stops once every picture the message shows is found; and a picture that
// cannot be had is counted, so the browser does not keep the message without it.
func TestAMessagesPictureIsAskedForAgainWhenOutlookIsBusy(t *testing.T) {
	t.Parallel()
	for _, always := range []bool{false, true} {
		a := newTestApp(t)
		tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
		token := tenant.Users[api.RoleRecruiter].Token
		f := &outlookMailFixture{folder: "inbox", flag: "flagged"}
		var mu sync.Mutex
		asked := map[string]int{}
		attached := []string{"logo", "other-1", "other-2", "other-3", "other-4"}
		connectTestOutlook(t, a, token, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			write := func(v any) { w.Header().Set("Content-Type", "application/json"); _ = json.NewEncoder(w).Encode(v) }
			switch {
			case r.URL.Path == "/me/messages/remote-message" && r.Method == http.MethodGet:
				write(map[string]any{"body": map[string]string{"contentType": "html", "content": `<p>Hi</p><img src="cid:logo@sig" alt="logo">`}})
			case r.URL.Path == "/me/messages/remote-message/attachments":
				list := []any{}
				for _, p := range attached {
					list = append(list, map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": p, "name": p + ".png", "isInline": true, "size": len(outlookLogo), "contentType": "image/png"})
				}
				write(map[string]any{"value": list})
			case strings.HasPrefix(r.URL.Path, "/me/messages/remote-message/attachments/"):
				id := strings.TrimPrefix(r.URL.Path, "/me/messages/remote-message/attachments/")
				mu.Lock()
				asked[id]++
				n := asked[id]
				mu.Unlock()
				if id == "logo" && (always || n == 1) {
					w.Header().Set("Retry-After", "0")
					w.WriteHeader(http.StatusTooManyRequests)
					return
				}
				write(map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": id, "contentId": id + "@sig",
					"contentType": "image/png", "contentBytes": base64.StdEncoding.EncodeToString(outlookLogo)})
			default:
				f.serve(w, r)
			}
		}))
		require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
		runCoreJobsUntilIdle(t, a, tenant.ID)
		var mail api.OutlookMailPage
		a.request("GET", "/v1/outlook/mail", token, nil).JSON(&mail)
		require.Len(t, mail.Items, 1)
		var body api.OutlookMessageBody
		a.request(http.MethodGet, "/v1/outlook/messages/"+mail.Items[0].Id, token, nil).JSON(&body)
		mu.Lock()
		if always {
			assert.Equal(t, 1, body.MissingPictures, "the logo Outlook would not give")
			assert.NotContains(t, body.Html.MustGet(), "data:image/png")
		} else {
			assert.Equal(t, 0, body.MissingPictures)
			assert.Contains(t, body.Html.MustGet(), "data:image/png", "given when asked again")
			assert.Equal(t, 2, asked["logo"])
			assert.Zero(t, asked["other-3"]+asked["other-4"], "no more fetched once the logo was found")
		}
		mu.Unlock()
	}
}
