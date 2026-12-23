package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A banner in one's own signature needs no right to the company's banners,
// and is not one of them (1.254.6).
func TestAPictureInOnesOwnSignature(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin, api.RoleViewer)
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token

	res := a.upload("/v1/email-signature/pictures", recruiter, "", "my-banner.png", bannerPNG)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var picture api.EmailBanner
	res.JSON(&picture)
	assert.Equal(t, http.StatusBadRequest, a.upload("/v1/email-signature/pictures", recruiter, "", "b.png", []byte("not an image")).Status)
	assert.Equal(t, http.StatusForbidden, a.upload("/v1/email-signature/pictures", tenant.Users[api.RoleViewer].Token, "", "b.png", bannerPNG).Status)

	// Not among the company's banners, nor deleted as one; its audit entry names no file.
	assert.NotContains(t, string(a.request("GET", "/v1/email-banners", recruiter, nil).Body), picture.Id)
	assert.Equal(t, http.StatusNotFound, a.request("DELETE", "/v1/email-banners/"+picture.Id, admin, nil).Status)
	assert.Equal(t, http.StatusOK, a.request("GET", "/v1/email-banners/"+picture.Id+"/file", recruiter, nil).Status)

	// Saved with the link it opens and the width it is shown at, and so in the email.
	linked := `<div>Dana Lim</div><div><a href="https://northwind.example/jobs"><img data-banner-id="` + picture.Id + `" width="480" alt="Northwind"></a></div>` +
		`<div><a href="tel:+60123456789">+60 12-345 6789</a></div>`
	var sig api.EmailSignature
	res = a.request("PUT", "/v1/email-signature", recruiter, map[string]any{"version": 0, "bodyHtml": linked})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&sig)
	assert.Regexp(t, `<a href="https://northwind.example/jobs"[^>]*><img [^>]*width="480"[^>]*></a>`, sig.BodyHtml)
	assert.Contains(t, sig.BodyHtml, `href="tel:+60123456789"`)

	f := &bannerDraftProvider{draftProvider: newDraftProvider(), files: map[string][]map[string]any{}}
	connectTestOutlook(t, a, recruiter, http.HandlerFunc(f.serve))
	require.Equal(t, http.StatusNoContent, a.request("POST", "/v1/outlook/mail", recruiter, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	res = a.request("POST", "/v1/outlook/drafts", recruiter, map[string]any{"to": []string{"samuel@client.test"}, "subject": "Profiles",
		"bodyHtml": `<p>Hi Samuel,</p><div data-signature="true">` + sig.BodyHtml + `</div>`})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	require.Len(t, f.filesOf("draft-id-0"), 1, "the picture goes with the email")
	assert.Regexp(t, `<a href="https://northwind.example/jobs"[^>]*><img [^>]*src="cid:`+picture.Id+`"[^>]*></a>`, f.body("draft-id-0"))
	assert.Regexp(t, `<img [^>]*width="480"`, f.body("draft-id-0"), "Outlook on Windows goes by the attribute")
}

// What Word and Outlook copy around a signature is many times its length:
// only what is kept counts, and one too long is said so (1.254.6).
func TestAPastedSignatureIsMeasuredByWhatIsKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	recruiter := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	word := `<!--` + strings.Repeat("mso-list ", 9000) + `--><p class="MsoNormal">Dana Lim</p>`
	res := a.request("PUT", "/v1/email-signature", recruiter, map[string]any{"version": 0, "bodyHtml": word})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var sig api.EmailSignature
	res.JSON(&sig)
	assert.Equal(t, "<p>Dana Lim</p>", sig.BodyHtml)

	res = a.request("PUT", "/v1/email-signature", recruiter, map[string]any{"version": 1, "bodyHtml": "<p>" + strings.Repeat("Dana Lim ", 5000) + "</p>"})
	assert.Equal(t, http.StatusRequestEntityTooLarge, res.Status)
	assert.Contains(t, string(res.Body), "too long")
}
