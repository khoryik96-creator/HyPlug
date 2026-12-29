package app_test

// A private link to a job's original JD or an ad's blind JD, for a WhatsApp
// message (which carries no files): it opens for anyone holding it for 90 days
// after it was made or last opened, then never; only the job's own files, only
// by your company; nothing while the job is in the bin.

import (
	"bytes"
	"context"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAPrivateLinkToTheJobsJD(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	elsewhere := testutil.Current.NewTenant(t, api.RoleRecruiter)
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Berhad"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	var jd, notes api.JdFile
	a.upload("/v1/jobs/"+job.Id+"/jd-files", token, "", "Maju Foods - Finance Manager JD.pdf", minimalPDF).JSON(&jd)
	a.upload("/v1/jobs/"+job.Id+"/jd-files", token, "", "Hiring notes.txt", []byte("<script>alert(1)</script> Finance Manager")).JSON(&notes)
	ad := a.adRequest(http.MethodPost, "/v1/jobs/"+job.Id+"/ads", token, map[string]any{
		"title": "Finance Manager", "description": "Maju Foods Berhad needs a Finance Manager.\n- Lead the monthly close",
	}, http.StatusCreated)

	share := func(tok, jobID string, body map[string]any, want int) api.SharedJobFile {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/jobs/"+jobID+"/shared-files", tok, body)
		require.Equal(t, want, res.Status, "%s", res.Body)
		var f api.SharedJobFile
		if want == http.StatusCreated {
			res.JSON(&f)
		}
		return f
	}
	open := a.openJDLink

	original := share(token, job.Id, map[string]any{"jdFileId": jd.Id}, http.StatusCreated)
	assert.Equal(t, "Maju Foods - Finance Manager JD.pdf", original.FileName)
	assert.WithinDuration(t, time.Now().Add(90*24*time.Hour), original.ExpiresAt, time.Minute, "for 90 days")
	assert.True(t, strings.HasPrefix(original.Url, a.deps.Config.PublicURL), "this HyPlug's own address: %s", original.Url)
	res := open(original.Url)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, bytes.Equal(minimalPDF, res.Body), "the file as uploaded")
	assert.Equal(t, "application/pdf", res.Header.Get("Content-Type"))
	assert.True(t, strings.HasPrefix(res.Header.Get("Content-Disposition"), "inline"), "a PDF opens in the browser")

	blind := share(token, job.Id, map[string]any{"adId": ad.Id}, http.StatusCreated)
	assert.True(t, strings.HasSuffix(blind.FileName, "(blind).pdf"), blind.FileName)
	res = open(blind.Url)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, bytes.HasPrefix(res.Body, []byte("%PDF")), "the ad's blind version, as a PDF")

	t.Run("a file that is not a PDF downloads, never shown as a page", func(t *testing.T) {
		res := open(share(token, job.Id, map[string]any{"jdFileId": notes.Id}, http.StatusCreated).Url)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.Equal(t, "application/octet-stream", res.Header.Get("Content-Type"))
		assert.True(t, strings.HasPrefix(res.Header.Get("Content-Disposition"), "attachment"))
	})

	t.Run("only the job's own JD or ad, one of the two, only your company's", func(t *testing.T) {
		share(token, job.Id, map[string]any{}, http.StatusBadRequest)
		share(token, job.Id, map[string]any{"jdFileId": jd.Id, "adId": ad.Id}, http.StatusBadRequest)
		another := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Accountant"})
		share(token, another.Id, map[string]any{"jdFileId": jd.Id}, http.StatusNotFound)
		share(token, another.Id, map[string]any{"adId": ad.Id}, http.StatusNotFound)
		share(elsewhere.Users[api.RoleRecruiter].Token, job.Id, map[string]any{"jdFileId": jd.Id}, http.StatusNotFound)
	})

	t.Run("a link changed, cut short or moved to another company opens nothing", func(t *testing.T) {
		// One character changed: a link may already end in "A" (1 in 16), so it is changed to another.
		assert.NotEqual(t, "tnt_x.secretA", lastChanged("tnt_x.secretA"), "always a different link")
		for _, link := range []string{
			original.Url[:len(original.Url)-1], lastChanged(original.Url),
			strings.Replace(original.Url, tenant.ID, elsewhere.ID, 1),
		} {
			res := open(link)
			assert.Equal(t, http.StatusNotFound, res.Status, link)
			assert.Equal(t, "text/html", res.Header.Get("Content-Type"))
			assert.Contains(t, string(res.Body), "This link does not open")
		}
	})

	t.Run("counted and in the audit log", func(t *testing.T) {
		var shared, opened, count int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT
			(SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'job.file_shared'),
			(SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'job.shared_file_opened'),
			(SELECT opened FROM job_shared_file WHERE tenant_id = $1 AND ad_id = $2)`, tenant.ID, ad.Id).Scan(&shared, &opened, &count))
		assert.Equal(t, 3, shared)
		assert.Equal(t, 3, opened)
		assert.Equal(t, 1, count)
	})

	t.Run("a job in the bin opens none of its links", func(t *testing.T) {
		require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "company", "id": company.Id}).Status, "its jobs go with it")
		assert.Equal(t, http.StatusNotFound, open(blind.Url).Status)
	})
}

// Recruiters send the same link again (in a message saved as a template, or
// copied from an older chat), so it opens for 90 days after it was last used.
func TestAJDLinkOpensForAsLongAsItIsUsed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token, ctx, db := tenant.Users[api.RoleRecruiter].Token, context.Background(), testutil.Current.Admin
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Berhad"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	var jd api.JdFile
	a.upload("/v1/jobs/"+job.Id+"/jd-files", token, "", "Finance Manager JD.pdf", minimalPDF).JSON(&jd)
	link := func() string {
		t.Helper()
		var f api.SharedJobFile
		a.request(http.MethodPost, "/v1/jobs/"+job.Id+"/shared-files", token, map[string]any{"jdFileId": jd.Id}).JSON(&f)
		require.NotEmpty(t, f.Url)
		return f.Url
	}
	const one = ` WHERE tenant_id = $1 AND token_hash = sha256($2::bytea)`
	secret := func(link string) []byte { return []byte(link[strings.LastIndex(link, ".")+1:]) }
	aged := func(link string, madeDaysAgo, endsInDays int) { // never opened since
		t.Helper()
		done, err := db.Exec(ctx, `UPDATE job_shared_file SET created_at = now() - make_interval(days => $3), expires_at = now() + make_interval(days => $4)`+one,
			tenant.ID, secret(link), madeDaysAgo, endsInDays)
		require.NoError(t, err)
		require.EqualValues(t, 1, done.RowsAffected())
	}
	ends := func(link string) (at time.Time) {
		t.Helper()
		require.NoError(t, db.QueryRow(ctx, `SELECT expires_at FROM job_shared_file`+one, tenant.ID, secret(link)).Scan(&at))
		return at
	}
	in := func(days int) time.Time { return time.Now().Add(time.Duration(days) * 24 * time.Hour) }

	t.Run("each opening gives it 90 more days", func(t *testing.T) {
		used := link()
		aged(used, 89, 1)
		require.Equal(t, http.StatusOK, a.openJDLink(used).Status, "on its last day")
		assert.WithinDuration(t, in(90), ends(used), time.Minute)
	})

	t.Run("one nobody opened for 90 days has ended", func(t *testing.T) {
		unused := link()
		aged(unused, 91, -1)
		res := a.openJDLink(unused)
		assert.Equal(t, http.StatusNotFound, res.Status)
		assert.Contains(t, string(res.Body), "not have been used for 90 days")
		assert.WithinDuration(t, in(-1), ends(unused), time.Minute, "asking for it does not bring it back")
	})

	t.Run("words typed straight after it in the message are left out", func(t *testing.T) {
		for _, after := range []string{"Thanks", ".Let me know", "_", ")"} {
			res := a.openJDLink(link() + after)
			require.Equal(t, http.StatusOK, res.Status, "%q: %s", after, res.Body)
			assert.True(t, bytes.Equal(minimalPDF, res.Body))
		}
	})

	t.Run("links sent before this update, for 14 days, open again", func(t *testing.T) {
		sent, inUse := link(), link()
		aged(sent, 20, -6)
		aged(inUse, 20, -6)
		_, err := db.Exec(ctx, `UPDATE job_shared_file SET last_opened_at = now() - interval '7 days'`+one, tenant.ID, secret(inUse))
		require.NoError(t, err)
		require.Equal(t, http.StatusNotFound, a.openJDLink(sent).Status)
		_, err = db.Exec(ctx, migrationStatement(t, "00380_shared_jd_links_last.sql", "UPDATE job_shared_file")+" WHERE tenant_id = $1", tenant.ID) // only this test's
		require.NoError(t, err)
		assert.WithinDuration(t, in(70), ends(sent), time.Minute, "90 days after it was made")
		assert.WithinDuration(t, in(83), ends(inUse), time.Minute, "90 days after it was last opened")
		assert.Equal(t, http.StatusOK, a.openJDLink(sent).Status)
	})
}

// openJDLink opens a private link as the candidate does: no sign-in.
func (a *testApp) openJDLink(link string) *response {
	a.t.Helper()
	u, err := url.Parse(link)
	require.NoError(a.t, err)
	return a.request(http.MethodGet, u.EscapedPath(), "", nil)
}

// lastChanged is the link with its last character changed (never to itself).
func lastChanged(link string) string {
	if strings.HasSuffix(link, "A") {
		return link[:len(link)-1] + "B"
	}
	return link[:len(link)-1] + "A"
}
