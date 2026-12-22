package app_test

// Any CV of a candidate may go on a client link (1.253.18): one HyPlug made,
// one edited in it, or one uploaded, their own included. What each one shows
// is said before the link is made, by the same rule that makes it.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// clientCvs is a candidate's CVs as the client link form offers them.
func (a *testApp) clientCvs(token, candidateID string) api.ClientCvList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/candidates/"+candidateID+"/client-cvs", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.ClientCvList
	res.JSON(&out)
	return out
}

// aiSays puts a result of the AI worker on the core queue and has it handled.
func (a *testApp) aiSays(tenantID string, kind api.JobKind, payload any) {
	a.t.Helper()
	body, err := json.Marshal(payload)
	require.NoError(a.t, err)
	_, err = testutil.Current.Admin.Exec(context.Background(), `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenantID, string(kind), string(body))
	require.NoError(a.t, err)
	runCoreJobsUntilIdle(a.t, a, tenantID)
}

// uploadCV uploads a CV, read as saying text ("" leaves it unread).
func (a *testApp) uploadCV(token, tenantID, candidateID, source, name string, data []byte, text string) string {
	a.t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, source, name, data)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	a.t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenantID)
	})
	if text != "" {
		a.aiSays(tenantID, api.JobKindDocumentTextExtracted, extractedText(doc.Id, text))
	}
	return doc.Id
}

func (a *testApp) clientCV(token, itemID string) *response {
	a.t.Helper()
	return a.request(http.MethodGet, "/v1/public/client-shortlists/"+token+"/candidates/"+itemID+"/cv", "", nil)
}

func offeredCv(t *testing.T, list api.ClientCvList, id string) api.ClientCv {
	t.Helper()
	for _, cv := range list.Items {
		if cv.DocumentId == id {
			return cv
		}
	}
	require.Fail(t, "not offered", id)
	return api.ClientCv{}
}

// danaOnAJob is Dana Lim, with an email and phone, on a job for Northwind.
func (a *testApp) danaOnAJob(token string) (jobID string, dana api.Candidate, app api.Application) {
	a.t.Helper()
	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	jobID = a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"}).Id
	dana = a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@mail.test", "phone": "+60 12-345 6789"})
	return jobID, dana, a.addToJob(token, jobID, dana.Id)
}

const danaCV = "DANA LIM\ndana.lim@mail.test | 012-345 6789\nFinance Manager, Northwind Trading"

// Every kind of uploaded CV goes on a link, and the client downloads that very
// file, named after the candidate and what the file is.
func TestAnyUploadedCVGoesOnAClientLink(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	jobID, dana, app := a.danaOnAJob(token)
	word := docxSaying(t, "DANA LIM dana.lim@mail.test")
	for _, up := range []struct {
		source, name string
		data         []byte
		ending       string
	}{
		{"original", "dana cv.pdf", pdfWith("own"), ".pdf"},
		{"jobstreet", "dana jobstreet.docx", word, ".docx"},
		{"formatted", "Agency profile.docx", agencyCV(t), ".docx"},
		{"other", "dana.txt", []byte("DANA LIM\nFinance Manager"), ".txt"},
	} {
		id := a.uploadCV(token, tenant.ID, dana.Id, up.source, up.name, up.data, danaCV)
		assert.Equal(t, api.ClientCvKindUploaded, offeredCv(t, a.clientCvs(token, dana.Id), id).Kind, up.name)
		created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": id}}}, http.StatusCreated)
		item := created.Shortlist.Candidates[0]
		assert.Equal(t, up.name, item.CvFileName.MustGet(), "the recruiter sees which CV was sent")
		page, raw := a.clientPage(link)
		require.Len(t, page.Candidates, 1)
		assert.Equal(t, "Dana Lim CV"+up.ending, page.Candidates[0].CvFileName.MustGet(), up.name)
		assert.NotContains(t, raw, "dana.lim@mail.test", "the page itself never has their contact details")
		assert.NotContains(t, raw, "345 6789")
		cv := a.clientCV(link, item.Id)
		require.Equal(t, http.StatusOK, cv.Status, "%s: %s", up.name, cv.Body)
		assert.Equal(t, up.data, cv.Body, up.name)
		assert.Equal(t, "application/octet-stream", cv.Header.Get("Content-Type"), "never run or shown by the browser on its own")
		assert.Contains(t, cv.Header.Get("Content-Disposition"), `attachment; filename="Dana Lim CV`+up.ending+`"`, up.name)
	}
}

// A Word upload is given as its PDF copy once that is made; one uploaded
// before copies were made gets one when the link is.
func TestAWordCVOnAClientLinkBecomesItsPDF(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	jobID, dana, app := a.danaOnAJob(token)
	word := docxSaying(t, "DANA LIM")
	id := a.uploadCV(token, tenant.ID, dana.Id, "original", "dana cv.docx", word, danaCV)
	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE document SET pdf_status = NULL WHERE id = $1`, id) // uploaded before copies were made
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenant.ID)
	require.NoError(t, err)

	created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": id}}}, http.StatusCreated)
	item := created.Shortlist.Candidates[0].Id
	var asked int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'document.render_pdf' AND payload->>'documentId' = $2`,
		tenant.ID, id).Scan(&asked))
	assert.Equal(t, 1, asked, "its PDF copy is asked for with the link")
	cv := a.clientCV(link, item)
	assert.Equal(t, word, cv.Body, "the Word file until then")
	assert.Contains(t, cv.Header.Get("Content-Disposition"), "Dana Lim CV.docx")

	pdf := []byte("%PDF-1.4 Dana")
	a.aiSays(tenant.ID, api.JobKindDocumentPdfRendered, api.DocumentPdfRenderedJob{DocumentId: id,
		PdfBase64: nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf)), Error: nullable.NewNullNullable[string]()})
	page, _ := a.clientPage(link)
	assert.Equal(t, "Dana Lim CV.pdf", page.Candidates[0].CvFileName.MustGet())
	cv = a.clientCV(link, item)
	assert.Equal(t, pdf, cv.Body)
	assert.Contains(t, cv.Header.Get("Content-Disposition"), "Dana Lim CV.pdf")
}

// What each CV itself shows is worked out from its text, never its name.
func TestTheRecruiterIsToldWhatEachCVShows(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	_, dana, _ := a.danaOnAJob(token)
	doc := func(id string) api.ClientCv { t.Helper(); return offeredCv(t, a.clientCvs(token, dana.Id), id) }

	own := a.uploadCV(token, tenant.ID, dana.Id, "original", "blind.pdf", pdfWith("own"), danaCV+"\nExpected Salary: MYR 6,500")
	assert.Equal(t, api.ClientCvShows{Name: true, Email: true, Phone: true, Salary: true}, doc(own).Shows, "whatever its name says")
	assert.True(t, doc(own).Checked)
	assert.False(t, doc(own).HidesName)

	elsewhere := a.uploadCV(token, tenant.ID, dana.Id, "formatted", "Dana Lim.pdf", pdfWith("blind"), "CANDIDATE PROFILE\nFinance Manager with 10 years in trading\nagency@agency.test 03-2222 3333")
	assert.Equal(t, api.ClientCvShows{}, doc(elsewhere).Shows, "a blind CV made elsewhere; the agency's own contact is not theirs")
	assert.True(t, doc(elsewhere).HidesName)

	scan := a.uploadCV(token, tenant.ID, dana.Id, "other", "scan.pdf", pdfWith("scan"), "")
	assert.False(t, doc(scan).Checked, "not read yet: never said to be clean")
	assert.True(t, doc(scan).HidesName)
	part := extractedText(scan, danaCV)
	part.Warnings = []string{"Page 2 could not be read."}
	a.aiSays(tenant.ID, api.JobKindDocumentTextExtracted, part)
	assert.False(t, doc(scan).Checked, "only read in part")
	assert.True(t, doc(scan).Shows.Email, "what was found is still said")

	contact, _ := a.formatCv(token, dana.Id, map[string]any{"showContact": true}, http.StatusCreated)
	assert.Equal(t, api.ClientCvShows{Name: true, Email: true, Phone: true}, doc(contact.DocumentId).Shows)
	blind, _ := a.formatCv(token, dana.Id, map[string]any{"blind": true}, http.StatusCreated)
	assert.Equal(t, api.ClientCvShows{}, doc(blind.DocumentId).Shows)
	assert.True(t, doc(blind.DocumentId).Checked, "read from the file itself, before the worker reads it")

	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+own, token, map[string]any{"main": true}).Status)
	list := a.clientCvs(token, dana.Id)
	var ids []string
	for _, cv := range list.Items {
		ids = append(ids, cv.DocumentId)
	}
	assert.Equal(t, []string{blind.DocumentId, contact.DocumentId, own, scan, elsewhere}, ids, "made by HyPlug, then uploaded: the main CV first")
	assert.Equal(t, blind.DocumentId, list.SuggestedId.MustGet())
	assert.Regexp(t, `^Candidate C-[0-9A-Z]{6}$`, list.Reference)
}

// The email and phone in a CV no longer stop it: the recruiter was told.
func TestACVShowingContactDetailsMayGo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	jobID, dana, app := a.danaOnAJob(token)
	made, _ := a.formatCv(token, dana.Id, map[string]any{"showContact": true}, http.StatusCreated)
	created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": made.DocumentId}}}, http.StatusCreated)
	assert.Equal(t, http.StatusOK, a.clientCV(link, created.Shortlist.Candidates[0].Id).Status)
}

// The name beside the CV: hidden when asked, and by itself when the CV does
// not show it.
func TestTheRecruiterMayHideTheNameBesideACV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	jobID, dana, app := a.danaOnAJob(token)
	named := a.uploadCV(token, tenant.ID, dana.Id, "original", "Dana Lim CV.pdf", pdfWith("own"), danaCV)
	elsewhere := a.uploadCV(token, tenant.ID, dana.Id, "formatted", "Dana Lim blind.pdf", pdfWith("blind"), "CANDIDATE PROFILE\nFinance Manager")
	blind, _ := a.formatCv(token, dana.Id, map[string]any{"blind": true}, http.StatusCreated)
	reference := a.clientCvs(token, dana.Id).Reference
	for _, c := range []struct {
		say, doc string
		hide     any
		want     string
	}{
		{"the CV shows it", named, nil, "Dana Lim"},
		{"asked to hide it", named, true, reference},
		{"a blind CV made elsewhere", elsewhere, nil, reference},
		{"asked to show it", elsewhere, false, "Dana Lim"},
		{"a blind CV HyPlug made, whatever is asked", blind.DocumentId, false, reference},
	} {
		chosen := map[string]any{"applicationId": app.Id, "documentId": c.doc}
		if c.hide != nil {
			chosen["hideName"] = c.hide
		}
		created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{chosen}}, http.StatusCreated)
		assert.Equal(t, c.want, created.Shortlist.Candidates[0].Label, c.say)
		page, raw := a.clientPage(link)
		assert.Equal(t, c.want, page.Candidates[0].Label, c.say)
		if c.want == reference {
			assert.NotContains(t, raw, "Dana", "%s: not even the file's name", c.say)
			assert.NotContains(t, a.clientCV(link, page.Candidates[0].Id).Header.Get("Content-Disposition"), "Dana", c.say)
		}
	}
}

// A CV HyPlug made with the salary goes only from those who may see
// salaries, and counts as a salary shown, once.
func TestACVWithTheSalaryGoesOnlyFromThoseWhoMaySeeIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(admin.Token, tenant.ID, map[string]map[string]any{"Siti": {"includeSalary": true}})
	siti := sj.candidates["Siti"].Id
	list := a.clientCvs(admin.Token, siti)
	require.Len(t, list.Items, 1)
	assert.True(t, list.Items[0].Shows.Salary, "said before the link is made")
	chosen := pick(sj, "Siti")
	chosen["note"], chosen["noteHasSalary"] = "Expects MYR 9,000", true
	a.makeShortlist(admin.Token, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti")}}, http.StatusCreated)
	shown := func() (n int) {
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT coalesce(sum(count), 0) FROM salary_view WHERE tenant_id = $1 AND user_id = $2 AND kind = 'client_link' AND candidate_id = $3`, tenant.ID, admin.ID, siti).Scan(&n))
		return n
	}
	assert.Equal(t, 1, shown(), "the salary left for the client")
	a.makeShortlist(admin.Token, sj.job.Id, map[string]any{"candidates": []any{chosen}}, http.StatusCreated)
	assert.Equal(t, 2, shown(), "in the CV and in the note: shown once")
	var said int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action LIKE 'client_shortlist%' AND (changes::text LIKE '%8000%' OR changes::text LIKE '%9,000%')`, tenant.ID).Scan(&said))
	assert.Zero(t, said, "no salary in the audit log")

	noSalary := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionCandidatesCompensationUpdate, api.PermissionPlacementsFeesRead)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": noSalary, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Empty(t, a.clientCvs(recruiter, siti).Items, "not offered")
	res := a.request(http.MethodPost, "/v1/jobs/"+sj.job.Id+"/client-shortlists", recruiter, map[string]any{"candidates": []any{pick(sj, "Siti")}})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeSHORTLISTCVNOTSHAREABLE, res.Error().Error.Code)
	assert.Contains(t, res.Error().Error.Message, "The CV chosen for Siti Tan includes the salary, which your role may not see")
}

// Someone whose role may not see documents is offered none, and sends none.
func TestACVGoesToAClientOnlyFromThoseWhoMayOpenIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	jobID, dana, app := a.danaOnAJob(owner)
	cv := a.uploadCV(owner, tenant.ID, dana.Id, "original", "dana.pdf", pdfWith("dana"), danaCV)
	noFiles := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionDocumentsRead)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": noFiles, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	require.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/documents/"+cv, recruiter, nil).Status, "they may not open it")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/candidates/"+dana.Id+"/client-cvs", recruiter, nil).Status)
	res := a.request(http.MethodPost, "/v1/jobs/"+jobID+"/client-shortlists", recruiter,
		map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": cv}}})
	require.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	assert.Contains(t, res.Error().Error.Message, "needs permission to see documents")
}

// Never a referee's file, nor one in the Bin; and only those who may share.
func TestAClientLinkNeverTakesAReferenceOrABinnedFile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleSourcer)
	token := tenant.Users[api.RoleAdmin].Token
	jobID, dana, app := a.danaOnAJob(token)
	binned := a.uploadCV(token, tenant.ID, dana.Id, "original", "old.pdf", pdfWith("old"), danaCV)
	require.Equal(t, http.StatusCreated, a.bin(token, map[string]any{"kind": "document", "id": binned}).Status)
	a.referenceNote(token, dana.Id, "referee.pdf", pdfWith("referee"), map[string]string{"refereeName": "Mei Tan"})
	var reference string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT id FROM document WHERE candidate_id = $1 AND source = 'reference'`, dana.Id).Scan(&reference))

	list := a.clientCvs(token, dana.Id)
	assert.Empty(t, list.Items)
	assert.True(t, list.SuggestedId.IsNull(), "no CV: nothing to choose")
	for say, id := range map[string]string{"a referee's file": reference, "in the Bin": binned, "no such file": "doc_00000000000000000000000000"} {
		res := a.request(http.MethodPost, "/v1/jobs/"+jobID+"/client-shortlists", token, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": id}}})
		require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s: %s", say, res.Body)
		assert.Equal(t, api.ErrorCodeSHORTLISTCVNOTSHAREABLE, res.Error().Error.Code, say)
	}
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/candidates/"+dana.Id+"/client-cvs", tenant.Users[api.RoleSourcer].Token, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/candidates/cand_00000000000000000000000000/client-cvs", token, nil).Status)
}

// A CV binned, or deleted for good, after the link was made: the client is
// told so beside that candidate, who can still be answered; the others work.
func TestACVGoneSinceBreaksOnlyItsOwnPlaceOnTheLink(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	token := tenant.Users[api.RoleAdmin].Token
	sj := a.shortlistJob(token, tenant.ID, map[string]map[string]any{"Arif": {}, "Mei": {}})
	mei := sj.candidates["Mei"].Id
	own := a.uploadCV(token, tenant.ID, mei, "original", "mei.pdf", pdfWith("mei"), "MEI TAN, accountant")
	chosen := pick(sj, "Mei")
	chosen["documentId"] = own
	created, link := a.makeShortlist(token, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Arif"), chosen}}, http.StatusCreated)
	arif, gone := created.Shortlist.Candidates[0].Id, created.Shortlist.Candidates[1].Id

	check := func(say string) {
		t.Helper()
		page, _ := a.clientPage(link)
		require.Len(t, page.Candidates, 2, say)
		assert.False(t, page.Candidates[0].CvFileName.IsNull(), "%s: the other CV opens", say)
		assert.True(t, page.Candidates[1].CvFileName.IsNull(), "%s: no longer available", say)
		assert.Equal(t, "Mei Tan", page.Candidates[1].Label, say)
		assert.Equal(t, http.StatusOK, a.clientCV(link, arif).Status, say)
		assert.Equal(t, http.StatusNotFound, a.clientCV(link, gone).Status, say)
		var list api.ClientShortlistList
		a.request(http.MethodGet, "/v1/jobs/"+sj.job.Id+"/client-shortlists", token, nil).JSON(&list)
		require.Len(t, list.Items[0].Candidates, 2, say)
		assert.True(t, list.Items[0].Candidates[1].CvFileName.IsNull(), "%s: the recruiter sees it too", say)
	}
	require.Equal(t, http.StatusCreated, a.bin(token, map[string]any{"kind": "document", "id": own}).Status)
	check("in the Bin")
	require.Equal(t, http.StatusOK, a.clientAnswer(link, gone, map[string]any{"decision": "approved", "comment": "Yes please"}).Status, "still answered")
	purgeNow(t, a, tenant.ID)
	check("deleted for good")
	page, _ := a.clientPage(link)
	assert.Equal(t, "Yes please", page.Candidates[1].Comment.MustGet(), "the client's answer is kept")
}
