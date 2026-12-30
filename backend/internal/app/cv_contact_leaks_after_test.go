package app_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// laidOutClean plays the AI worker laying a leaking CV out again without the
// details: cv is what the file says then.
func (a *testApp) laidOutClean(aiConn *pgx.Conn, runID string, cv map[string]any) {
	a.t.Helper()
	job := claimAIJobWhere(a.t, aiConn, "studioCvId", runID)
	require.Equal(a.t, string(api.JobKindCvRenderStudio), job.Kind)
	done := rendered(a.t, job, simpleDocx(a.t, "DANA LIM | Senior Accountant | Contoh Berhad"), "")
	if cv != nil {
		done.Cv = nullable.NewNullableWithValue(cv)
	}
	answerAIJob(a.t, a, aiConn, job, api.JobKindCvStudioRendered, done)
}

// laidOutAgainWaiting counts the CVs waiting to be laid out again.
func laidOutAgainWaiting(t *testing.T, tenantID string) (n int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(),
		`SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'cv.render_studio' AND status IN ('pending', 'running')`, tenantID).Scan(&n))
	return n
}

// The clean file is looked through as every other. Were it found to show some
// still, laying it out again would make another, and so on without end: it is
// a person's to do. So is a CV the AI worker took nothing out of.
func TestACleanedCVFoundAgainIsAPersonsToDo(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	run := formattedSaying(t, a, aiConn, token, c.Id, false, leakedCV(), leakedText)
	other := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	same := formattedSaying(t, a, aiConn, token, other.Id, false, leakedCV(), leakedText)
	a.afterTheUpdate(aiConn, tenant.ID)

	left := studioContent("Accountant.")
	role := left["work_experiences"].([]any)[0].(map[string]any)["roles"].([]any)[0].(map[string]any)
	role["bullets"] = []any{"PO Number:\n019-345 6789"} // reads as a number to call, on its own line
	a.laidOutClean(aiConn, run.Id, left)
	a.laidOutClean(aiConn, same.Id, nil)
	content := a.studioContent(token, same.Id)
	assert.Equal(t, same.DocumentId.MustGet(), content.DocumentId, "nothing taken out: no new file")
	assert.False(t, content.Saving)

	require.Equal(t, []int{1}, a.checkGoesOn(aiConn, tenant.ID), "the clean one")
	clean := a.studioContent(token, run.Id).DocumentId
	status := map[string]api.CvContactLeakStatus{}
	for _, l := range a.contactLeaks(token) {
		status[l.DocumentId] = l.Status
	}
	assert.Equal(t, map[string]api.CvContactLeakStatus{
		run.DocumentId.MustGet(): api.CvContactLeakStatusCleaned, same.DocumentId.MustGet(): api.CvContactLeakStatusByHand, clean: api.CvContactLeakStatusByHand,
	}, status)
	assert.Zero(t, laidOutAgainWaiting(t, tenant.ID))
	assert.Empty(t, a.checkGoesOn(aiConn, tenant.ID), "through with them all")
}

// Every job a CV had was a line of contact details: they come out, on the
// client's link too, but with no job left it is not called clean. A person has
// to format it again, and is told until the file is gone.
func TestACVWithNoJobLeftOnceCleanedHasToBeFormattedAgain(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	jobID, dana, app := a.danaOnAJob(token)
	only, none := leakedCV(), studioContent("Accountant.")
	only["work_experiences"] = only["work_experiences"].([]any)[:1]
	none["work_experiences"] = []any{}
	run := formattedSaying(t, a, aiConn, token, dana.Id, false, only, leakedText)
	old := run.DocumentId.MustGet()
	created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": old}}}, http.StatusCreated)
	a.afterTheUpdate(aiConn, tenant.ID)
	require.Len(t, a.contactLeaks(token), 1)
	require.False(t, a.contactLeaks(token)[0].FormatAgain, "being cleaned")
	a.laidOutClean(aiConn, run.Id, none)

	clean := a.studioContent(token, run.Id).DocumentId
	require.NotEqual(t, old, clean)
	file := a.clientCV(link, created.Shortlist.Candidates[0].Id)
	require.Equal(t, http.StatusOK, file.Status)
	assert.NotContains(t, docxText(t, file.Body), "dana.lim", "the details are out all the same")
	require.Equal(t, []int{1}, a.checkGoesOn(aiConn, tenant.ID), "the clean one shows none")
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1)
	assert.Equal(t, api.CvContactLeakStatusByHand, leaks[0].Status, "not cleaned")
	assert.True(t, leaks[0].FormatAgain)
	require.Len(t, leaks[0].Sent, 1)
	assert.True(t, leaks[0].Sent[0].OpenedAt.IsNull(), "the client opened the clean one only")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+clean, token, nil).Status)
	leaks = a.contactLeaks(token)
	require.Len(t, leaks, 1, "a client had a link to it")
	assert.Equal(t, api.CvContactLeakStatusDeleted, leaks[0].Status)
	assert.False(t, leaks[0].FormatAgain)
}

// A CV HyPlug cleaned by itself is no newer than one a recruiter made since:
// that one is still the first offered for a client.
func TestACleanedCVKeepsItsPlaceAmongTheCandidatesCVs(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	older := formattedSaying(t, a, aiConn, token, c.Id, false, leakedCV(), leakedText)
	newer := formattedSaying(t, a, aiConn, token, c.Id, false, studioContent("Accountant."), "DANA LIM | Senior Accountant").DocumentId.MustGet()
	made := offeredCv(t, a.clientCvs(token, c.Id), older.DocumentId.MustGet()).CreatedAt

	a.afterTheUpdate(aiConn, tenant.ID)
	a.laidOutClean(aiConn, older.Id, studioContent("Accountant."))
	clean := a.studioContent(token, older.Id).DocumentId
	require.NotEqual(t, older.DocumentId.MustGet(), clean)
	offered := a.clientCvs(token, c.Id)
	assert.Equal(t, newer, offered.SuggestedId.MustGet())
	assert.Equal(t, made, offeredCv(t, offered, clean).CreatedAt, "made when the old one was")
	var docs api.DocumentList
	a.request(http.MethodGet, "/v1/candidates/"+c.Id+"/documents", token, nil).JSON(&docs)
	require.NotEmpty(t, docs.Items)
	assert.Equal(t, newer, docs.Items[0].Id, "the newest is first")
}

// The list tells which client had the details: a link opened, or an email
// sent, after the CV was found counts too.
func TestWhereALeakingCVWentIsKeptUpToDate(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	jobID, dana, app := a.danaOnAJob(token)
	run := formattedSaying(t, a, aiConn, token, dana.Id, false, leakedCV(), leakedText)
	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.tan@mail.test"})
	meis := a.addToJob(token, jobID, mei.Id)
	uploaded := a.uploadCV(token, tenant.ID, mei.Id, "formatted", "Mei formatted.docx", simpleDocx(t, "MEI TAN | Mobile: 012-345 6789"), "MEI TAN")
	linkWith := func(applicationID, documentID string) string {
		t.Helper()
		_, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": applicationID, "documentId": documentID}}}, http.StatusCreated)
		return link
	}
	email := func(by, to, documentID string) {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/emails", by, map[string]any{"to": []string{to}, "subject": "CV", "body": "As discussed.",
			"candidateId": mei.Id, "cvs": []any{map[string]any{"documentId": documentID}}})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	}
	opened, unopened := linkWith(app.Id, run.DocumentId.MustGet()), linkWith(app.Id, run.DocumentId.MustGet())
	linkWith(app.Id, run.DocumentId.MustGet()) // its job deleted for good while the CV is being cleaned
	byHandLink := linkWith(meis.Id, uploaded)
	email(token, "first@client.test", uploaded)
	a.afterTheUpdate(aiConn, tenant.ID)
	leak := func(id string) api.CvContactLeak {
		t.Helper()
		for _, l := range a.contactLeaks(token) {
			if l.DocumentId == id {
				return l
			}
		}
		require.Fail(t, "not listed", id)
		return api.CvContactLeak{}
	}
	old := run.DocumentId.MustGet()
	before := leak(old)
	require.Equal(t, api.CvContactLeakStatusCleaning, before.Status)
	require.Len(t, before.Sent, 3)
	assert.True(t, before.Sent[0].OpenedAt.IsNull())

	// One client opens their link while the CV is being cleaned, the other after.
	a.clientPage(opened)
	assert.False(t, leak(old).Sent[0].OpenedAt.IsNull(), "said at once")
	_, err := testutil.Current.Admin.Exec(t.Context(), `DELETE FROM client_shortlist WHERE tenant_id = $1 AND created_at = $2`, tenant.ID, before.Sent[2].At)
	require.NoError(t, err)
	a.laidOutClean(aiConn, run.Id, studioContent("Accountant."))
	a.clientPage(unopened)
	cleaned := leak(old)
	require.Equal(t, api.CvContactLeakStatusCleaned, cleaned.Status)
	require.Len(t, cleaned.Sent, 3, "the link that is gone went out all the same")
	assert.False(t, cleaned.Sent[0].OpenedAt.IsNull(), "they had the details")
	assert.True(t, cleaned.Sent[1].OpenedAt.IsNull(), "they opened the clean one only")

	// One for a person to do goes on as it is: opened, linked and emailed since.
	require.Len(t, leak(uploaded).Sent, 2)
	assert.True(t, leak(uploaded).Sent[0].OpenedAt.IsNull())
	a.clientPage(byHandLink)
	linkWith(meis.Id, uploaded)
	email(owner, "second@client.test", uploaded) // a colleague's email, which the recruiter may not open
	email(owner, "mei.tan@mail.test", uploaded)  // to herself
	sent := leak(uploaded).Sent
	require.Len(t, sent, 4)
	assert.False(t, sent[0].OpenedAt.IsNull())
	assert.True(t, sent[1].OpenedAt.IsNull())
	assert.Equal(t, []string{"first@client.test", "second@client.test"}, []string{sent[2].To, sent[3].To})

	// Deleted for good, its places on links with it: said as it was by then.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+uploaded, token, nil).Status)
	assert.Equal(t, api.CvContactLeakStatusDeleted, leak(uploaded).Status)
	assert.Equal(t, sent, leak(uploaded).Sent)
}

// A CV replaced by a newer one is off its links: a client who opens one then
// never had the details from it.
func TestALinkOpenedOnceALeakingCVIsInTheBinDidNotShowIt(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	jobID, dana, app := a.danaOnAJob(token)
	doc := a.uploadCV(token, tenant.ID, dana.Id, "formatted", "Dana formatted.docx", simpleDocx(t, leakedText), leakedText)
	_, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": doc}}}, http.StatusCreated)
	a.afterTheUpdate(aiConn, tenant.ID)
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE document SET binned_at = now(), is_main = false WHERE id = $1`, doc)
	require.NoError(t, err)
	a.clientPage(link)
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1)
	assert.Equal(t, api.CvContactLeakStatusDeleted, leaks[0].Status)
	require.Len(t, leaks[0].Sent, 1)
	assert.True(t, leaks[0].Sent[0].OpenedAt.IsNull())
}

// docxWithFooter is a Word file with a page footer.
func docxWithFooter(t *testing.T, text, footer string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	const ns = ` xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`
	for name, body := range map[string]string{
		"word/document.xml": `<w:document` + ns + `><w:body><w:p><w:r><w:t>` + text + `</w:t></w:r></w:p></w:body></w:document>`,
		"word/footer1.xml":  `<w:ftr` + ns + `><w:p><w:r><w:t>` + footer + `</w:t></w:r></w:p></w:ftr>`,
	} {
		w, err := zw.Create(name)
		require.NoError(t, err)
		_, err = w.Write([]byte(body))
		require.NoError(t, err)
	}
	require.NoError(t, zw.Close())
	return buf.Bytes()
}

// The general address, number and links on the agency's own Word template are
// the agency's, at a domain no one signs in with too: a CV that shows only
// those shows no way to reach the candidate.
func TestWhatTheAgencysOwnTemplateSaysIsNotTheCandidates(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	const letterhead = "Contoh Talent | Tel +60 3-345 6789 | hello@contoh-talent.example | linkedin.com/in/contoh-talent | wa.me/6033456789"
	res := a.uploadTemplate(token, "Contoh", docxWithFooter(t, "{{candidate.fullName}} {{candidate.phone}}", letterhead))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var template api.CvTemplate
	res.JSON(&template)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "phone": "+60 19-876 5432"})
	fine, text := a.formatCv(token, c.Id, map[string]any{"templateId": template.Id}, http.StatusCreated)
	require.Contains(t, text, "Dana Lim")
	assert.Equal(t, api.ClientCvShows{Name: true}, offeredCv(t, a.clientCvs(token, c.Id), fine.DocumentId).Shows, "no warning on a client link")
	leaking := a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana formatted.docx", docxWithFooter(t, "DANA LIM | someone@else.example", letterhead), "DANA LIM")

	assert.Equal(t, []int{2}, a.afterTheUpdate(aiConn, tenant.ID))
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1, "not the one with the letterhead only")
	assert.Equal(t, leaking, leaks[0].DocumentId)
	assert.Equal(t, []api.CvContactKind{api.CvContactKindEmail}, leaks[0].Shows)
	var asked string
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT payload::text FROM job WHERE tenant_id = $1 AND kind = 'cv.find_contacts'`, tenant.ID).Scan(&asked))
	require.True(t, json.Valid([]byte(asked)))
	assert.NotContains(t, asked, "contoh-talent")
	assert.NotContains(t, asked, "345 6789")
}

// startLookThrough queues a company's look through its formatted CVs.
func startLookThrough(t *testing.T, tenantID string) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(t.Context(), `SELECT job_enqueue($1, 'core', 'cv.contact_check', '{"after": ""}'::jsonb, NULL)`, tenantID)
	require.NoError(t, err)
}

// askedToFind starts it and is what the AI worker is given, by document
// (checkGoesOn answers it).
func (a *testApp) askedToFind(tenantID string) map[string]api.CvToLookThrough {
	a.t.Helper()
	startLookThrough(a.t, tenantID)
	runCoreJobsUntilIdle(a.t, a, tenantID)
	var raw []byte
	require.NoError(a.t, testutil.Current.Admin.QueryRow(a.t.Context(), `SELECT payload FROM job
		WHERE tenant_id = $1 AND kind = 'cv.find_contacts' AND status = 'pending'`, tenantID).Scan(&raw))
	var ask api.CvFindContactsJob
	require.NoError(a.t, json.Unmarshal(raw, &ask))
	out := map[string]api.CvToLookThrough{}
	for _, cv := range ask.Cvs {
		out[cv.DocumentId] = cv
	}
	return out
}

// A PDF's own ID, which is not on its pages, may have a zero byte: no job can
// carry one, and the CVs after it are looked through all the same.
func TestAPDFWithAZeroByteInItDoesNotStopTheLookThroughTheOthers(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	pdf := []byte("%PDF-1.7\n1 0 obj <</Type/Catalog>> endobj\n2 0 obj <</Type/XRef/Size 3/W[1 4 2]/Root 1 0 R" +
		"/ID[<1F00A4B2C39D4E8F90A1B2C3D4E5F607><1F00A4B2C39D4E8F90A1B2C3D4E5F607>]/Length 0>>\nstream\n\nendstream\nendobj\nstartxref\n10\n%%EOF\n")
	made := []string{
		a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana.pdf", pdf, "DANA LIM | Mobile: 012-345 6789"),
		a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana.docx", simpleDocx(t, "DANA LIM | Mobile: 012-345 6789"), "DANA LIM"),
	}
	a.afterTheUpdate(aiConn, tenant.ID)
	var listed []string
	for _, l := range a.contactLeaks(token) {
		listed = append(listed, l.DocumentId)
	}
	assert.ElementsMatch(t, made, listed)
}

// A few that cannot be sent to be looked through, whatever it is, do not stop
// the rest.
func TestTheLookThroughFormattedCVsGoesOnPastAFewThatCannotBeSent(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	docs := make([]string, 6)
	for i := range docs {
		c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
		docs[i] = a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana.docx", simpleDocx(t, leakedText), "DANA LIM")
	}
	admin := testutil.Current.Admin
	refuse := "test_not_sent_" + strings.ToLower(docs[0][len(docs[0])-8:])
	_, err := admin.Exec(t.Context(), `CREATE FUNCTION `+refuse+`() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.payload::text LIKE '%`+docs[0]+`%' THEN RAISE EXCEPTION 'this cannot be sent'; END IF; RETURN NEW; END $$;
		CREATE TRIGGER `+refuse+` BEFORE INSERT ON job FOR EACH ROW WHEN (NEW.kind = 'cv.find_contacts') EXECUTE FUNCTION `+refuse+`()`)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), `DROP TRIGGER IF EXISTS `+refuse+` ON job; DROP FUNCTION IF EXISTS `+refuse+`()`)
	})
	startLookThrough(t, tenant.ID)
	_, err = admin.Exec(t.Context(), `UPDATE job SET max_attempts = 1 WHERE tenant_id = $1 AND kind = 'cv.contact_check'`, tenant.ID)
	require.NoError(t, err)
	assert.Equal(t, []int{1}, a.checkGoesOn(aiConn, tenant.ID))
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1)
	assert.Equal(t, docs[5], leaks[0].DocumentId)
}

// The other address and number on a candidate's profile are theirs as much as
// the first: looked for on their CVs, and an email there went to no client.
func TestTheCandidatesOtherAddressAndNumberAreTheirs(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana." + tenant.ID + "@mail.test", "phone": "+60 12-345 6789",
		"altEmail": "dana.home@mail.test", "altPhone": "+60 19-876 5432"})
	doc := a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana formatted.docx", simpleDocx(t, "DANA LIM | someone@mail.test"), "DANA LIM")
	for _, to := range []string{"Dana.Home@mail.test", "hr@client.test"} {
		res := a.request(http.MethodPost, "/v1/emails", token, map[string]any{"to": []string{to}, "subject": "CV", "body": "As discussed.",
			"candidateId": c.Id, "cvs": []any{map[string]any{"documentId": doc}}})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	}
	reach := a.askedToFind(tenant.ID)[doc].Reach
	assert.Contains(t, reach.Email, ", dana.home@mail.test")
	assert.Contains(t, reach.Phone, "123456789")
	assert.Contains(t, reach.Phone, "198765432")
	a.checkGoesOn(aiConn, tenant.ID)
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1)
	require.Len(t, leaks[0].Sent, 1, "not the one to Dana herself")
	assert.Equal(t, "hr@client.test", leaks[0].Sent[0].To)
}

// A template made for a client may have the client's address: the client is no
// colleague for it, and no one else there is the agency.
func TestAClientsAddressOnATemplateDoesNotMakeThemTheAgency(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, bigAllowance)
	const letterhead = "Contoh Talent | hello@contoh-talent.example | Prepared for hr@northwind.example"
	res := a.uploadTemplate(token, "For Northwind", docxWithFooter(t, "{{candidate.fullName}}", letterhead))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	fine := a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana.docx", docxWithFooter(t, "DANA LIM", letterhead), "DANA LIM")
	leaking := a.uploadCV(token, tenant.ID, c.Id, "formatted", "Dana at Northwind.docx", docxWithFooter(t, "DANA LIM | 012-345 6789 | dana@northwind.example", letterhead), "DANA LIM")
	clients := []string{"farah@northwind.example", "hr@northwind.example", "x@other-client.example"}
	for _, to := range clients {
		res := a.request(http.MethodPost, "/v1/emails", token, map[string]any{"to": []string{to}, "subject": "CV", "body": "As discussed.",
			"candidateId": c.Id, "cvs": []any{map[string]any{"documentId": leaking}}})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	}
	assert.NotContains(t, a.askedToFind(tenant.ID)[fine].Text.MustGet(), "@", "what the template itself says")
	a.checkGoesOn(aiConn, tenant.ID)
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1)
	assert.Equal(t, leaking, leaks[0].DocumentId)
	assert.Equal(t, []api.CvContactKind{api.CvContactKindPhone, api.CvContactKindEmail}, leaks[0].Shows, "Dana's own address there")
	var to []string
	for _, s := range leaks[0].Sent {
		to = append(to, s.To)
	}
	assert.ElementsMatch(t, clients, to)
}
