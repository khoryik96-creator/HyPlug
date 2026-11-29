package app_test

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// downloadAllTest is a mailbox whose one message has the Download all
// fixture's files, the second of which Outlook sends only once let.
type downloadAllTest struct {
	a           *testApp
	token, path string
	server      *httptest.Server
	gate        chan struct{} // closed: Outlook sends the second file
	once        sync.Once
	secondFails bool
}

// let lets Outlook send the second file, to every download.
func (d *downloadAllTest) let() { d.once.Do(func() { close(d.gate) }) }

func startDownloadAllTest(t *testing.T) *downloadAllTest {
	t.Helper()
	d := &downloadAllTest{a: newTestApp(t), gate: make(chan struct{})}
	t.Cleanup(d.let)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	d.token = tenant.Users[api.RoleRecruiter].Token
	f := &outlookMailFixture{folder: "inbox"}
	connectTestOutlook(t, d.a, d.token, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/me/messages/remote-message/attachments") {
			f.serve(w, r)
			return
		}
		if strings.HasSuffix(r.URL.Path, "/cv-2/$value") {
			select {
			case <-d.gate:
			case <-r.Context().Done():
				return
			}
			if d.secondFails {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
		}
		serveDownloadAllFixture(w, r)
	}))
	require.Equal(t, 204, d.a.request("POST", "/v1/outlook/mail", d.token, nil).Status)
	runCoreJobsUntilIdle(t, d.a, tenant.ID)
	var mailbox api.OutlookMailPage
	d.a.request("GET", "/v1/outlook/mail", d.token, nil).JSON(&mailbox)
	require.Len(t, mailbox.Items, 1)
	d.path = "/v1/outlook/messages/" + mailbox.Items[0].Id + "/attachments/zip"
	d.server = httptest.NewServer(d.a.handler)
	t.Cleanup(d.server.Close)
	return d
}

// open starts a download over a real connection; it answers once the
// response's headers have arrived.
func (d *downloadAllTest) open(t *testing.T) *http.Response {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	t.Cleanup(cancel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, d.server.URL+d.path, nil)
	require.NoError(t, err)
	req.Header.Set("Authorization", "Bearer "+d.token)
	res, err := d.server.Client().Do(req)
	require.NoError(t, err)
	t.Cleanup(func() { _ = res.Body.Close() })
	return res
}

func unzipped(t *testing.T, body []byte) map[string]string {
	t.Helper()
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	require.NoError(t, err)
	got := map[string]string{}
	for _, file := range archive.File {
		rc, err := file.Open()
		require.NoError(t, err)
		data, err := io.ReadAll(rc)
		require.NoError(t, err)
		require.NoError(t, rc.Close())
		got[file.Name] = string(data)
	}
	return got
}

// The zip starts at once and is sent as it is made: it does not wait for
// every file from Outlook first.
func TestDownloadAllStartsBeforeEveryFileHasCome(t *testing.T) {
	t.Parallel()
	d := startDownloadAllTest(t)
	started := make(chan *http.Response, 1)
	go func() { started <- d.open(t) }() //nolint:bodyclose // open closes it when the test ends
	var res *http.Response
	select {
	case res = <-started:
	case <-time.After(5 * time.Second):
		d.let()
		t.Fatal("the download did not start before Outlook sent every file")
	}
	require.Equal(t, http.StatusOK, res.StatusCode)
	assert.Equal(t, "application/zip", res.Header.Get("Content-Type"))
	assert.Contains(t, res.Header.Get("Content-Disposition"), "Attachments.zip")
	assert.Equal(t, "no-store", res.Header.Get("Cache-Control"))
	d.let()
	body, err := io.ReadAll(res.Body)
	require.NoError(t, err)
	got := unzipped(t, body)
	assert.Equal(t, "%PDF first CV", got["CV.pdf"])
	assert.Equal(t, "%PDF second CV", got["cv (2).PDF"])
	assert.Contains(t, got["Left out.txt"], "Portfolio.pdf: over 20 MB")
}

// A file Outlook will not give is left out and said so; the rest still come.
func TestDownloadAllLeavesOutAFileOutlookWouldNotGive(t *testing.T) {
	t.Parallel()
	d := startDownloadAllTest(t)
	d.secondFails = true
	d.let()
	res := d.a.request("GET", d.path, d.token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	got := unzipped(t, res.Body)
	assert.Equal(t, "%PDF first CV", got["CV.pdf"])
	assert.NotContains(t, got, "cv (2).PDF")
	assert.Contains(t, got["Left out.txt"], "cv.PDF: Outlook did not give it")
}

// Two zips at once per person: a third waits for one of them to finish.
func TestDownloadAllMakesTwoZipsAtOnceForAPerson(t *testing.T) {
	t.Parallel()
	d := startDownloadAllTest(t)
	first, second := d.open(t), d.open(t) //nolint:bodyclose // open closes them when the test ends
	require.Equal(t, http.StatusOK, first.StatusCode, "both waiting for Outlook's second file")
	require.Equal(t, http.StatusOK, second.StatusCode)

	res := d.a.request("GET", d.path, d.token, nil)
	require.Equal(t, http.StatusTooManyRequests, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeOUTLOOKDOWNLOADSBUSY, res.Error().Error.Code)

	d.let()
	for _, r := range []*http.Response{first, second} {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		assert.Contains(t, unzipped(t, body), "cv (2).PDF")
	}
	require.Eventually(t, func() bool { return d.a.request("GET", d.path, d.token, nil).Status == http.StatusOK },
		5*time.Second, 50*time.Millisecond, "the slots are free once the zips are sent")
}
