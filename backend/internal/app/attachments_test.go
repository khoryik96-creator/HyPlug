package app_test

import (
	"bytes"
	"context"
	"mime/multipart"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// attach keeps a file with a contact, a job or a placement.
func (a *testApp) attach(token, subjectType, subjectID, fileName string, content []byte) *response {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	require.NoError(a.t, w.WriteField("subjectType", subjectType))
	require.NoError(a.t, w.WriteField("subjectId", subjectID))
	part, err := w.CreateFormFile("file", fileName)
	require.NoError(a.t, err)
	_, err = part.Write(content)
	require.NoError(a.t, err)
	require.NoError(a.t, w.Close())
	return a.request(http.MethodPost, "/v1/attachments", token, &buf, "Content-Type", w.FormDataContentType())
}

func (a *testApp) attached(token, subjectType, subjectID, fileName string, content []byte) api.Attachment {
	a.t.Helper()
	res := a.attach(token, subjectType, subjectID, fileName, content)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var f api.Attachment
	res.JSON(&f)
	return f
}

// attachments are the names of the files kept with a record.
func (a *testApp) attachments(token, subjectType, subjectID string) []string {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/attachments?subjectType="+subjectType+"&subjectId="+subjectID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.AttachmentList
	res.JSON(&list)
	names := []string{}
	for _, f := range list.Items {
		names = append(names, f.FileName)
	}
	return names
}

func storedKey(t *testing.T, attachmentID string) string {
	t.Helper()
	return adminText(t, `SELECT storage_key FROM attachment WHERE id = $1`, attachmentID)
}

func TestFilesAreKeptWithContactsAndJobs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleViewer)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	recruiter, viewer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleViewer].Token
	company := a.createCompany(recruiter, map[string]any{"name": "Maju Foods Berhad"})
	contact := a.createContact(recruiter, map[string]any{"companyId": company.Id, "firstName": "Farah"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Payroll Executive"})

	card := a.attached(recruiter, "contact", contact.Id, `C:\Scans\Business card.pdf`, minimalPDF)
	assert.Equal(t, "Business card.pdf", card.FileName)
	assert.Equal(t, "application/pdf", card.ContentType)
	assert.Equal(t, len(minimalPDF), card.SizeBytes)
	assert.True(t, card.ImportedFrom.IsNull(), "added here")
	assert.NotEmpty(t, card.CreatedByName.MustGet())
	brief := a.attached(recruiter, "job", job.Id, "brief.txt", []byte("Two rounds, then the CFO."))

	assert.Equal(t, []string{"Business card.pdf"}, a.attachments(viewer, "contact", contact.Id))
	assert.Equal(t, []string{"brief.txt"}, a.attachments(viewer, "job", job.Id), "each record its own")
	a.attached(recruiter, "job", job.Id, "org chart.pdf", minimalPDF)
	assert.Equal(t, []string{"org chart.pdf", "brief.txt"}, a.attachments(viewer, "job", job.Id), "newest first")
	res := a.request(http.MethodGet, "/v1/attachments/"+brief.Id+"/file", viewer, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "Two rounds, then the CFO.", string(res.Body))
	assert.Contains(t, res.Header.Get("Content-Disposition"), "brief.txt")
	assert.Contains(t, adminText(t, `SELECT changes::text FROM audit_log WHERE action = 'contact.file_added' AND entity_id = $1`, contact.Id), "Business card.pdf")

	t.Run("what is not a record or a file is refused", func(t *testing.T) {
		assert.Equal(t, http.StatusBadRequest, a.attach(recruiter, "company", company.Id, "x.pdf", minimalPDF).Status, "a company's are its documents")
		assert.Equal(t, []string{"file"}, fieldNames(t, a.attach(recruiter, "job", job.Id, "x.exe", []byte{0x4d, 0x5a, 0x90, 0x00}).Error()))
		assert.Equal(t, []string{"file"}, fieldNames(t, a.attach(recruiter, "job", job.Id, "x.pdf", nil).Error()))
		assert.Equal(t, []string{"subjectId"}, fieldNames(t, a.attach(recruiter, "job", "", "x.pdf", minimalPDF).Error()))
		assert.Equal(t, http.StatusNotFound, a.attach(recruiter, "contact", job.Id, "x.pdf", minimalPDF).Status, "a job is no contact")
		assert.Equal(t, http.StatusForbidden, a.attach(viewer, "job", job.Id, "x.pdf", minimalPDF).Status, "viewers only read")
	})

	t.Run("deleting is a permission of its own: owners and admins to start with", func(t *testing.T) {
		key := storedKey(t, brief.Id)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodDelete, "/v1/attachments/"+brief.Id, recruiter, nil).Status)
		assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/attachments/"+brief.Id, admin, nil).Status)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/attachments/"+brief.Id, admin, nil).Status)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments/"+brief.Id+"/file", viewer, nil).Status)
		_, err := a.deps.Files.Open(key)
		require.Error(t, err, "the stored file goes too")
	})

	t.Run("a role that may not see or change the record gets none of its files", func(t *testing.T) {
		less := []api.Permission{}
		for _, p := range authz.PermissionsForRole(api.RoleRecruiter) {
			if p != api.PermissionJobsUpdate && p != api.PermissionContactsRead {
				less = append(less, p)
			}
		}
		a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": less, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
		assert.Equal(t, http.StatusForbidden, a.attach(recruiter, "job", job.Id, "x.pdf", minimalPDF).Status)
		assert.Len(t, a.attachments(recruiter, "job", job.Id), 1)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/attachments?subjectType=contact&subjectId="+contact.Id, recruiter, nil).Status)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/attachments/"+card.Id+"/file", recruiter, nil).Status)
	})

	t.Run("another agency sees none of them", func(t *testing.T) {
		other := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments?subjectType=contact&subjectId="+contact.Id, other, nil).Status)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments/"+card.Id+"/file", other, nil).Status)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/attachments/"+card.Id, other, nil).Status)
	})
}

// A placement's files (an offer letter, a contract) show pay: only those who
// may see its salary and fee see them, or that there are any.
func TestAPlacementsFilesAreForThoseWhoSeeItsPay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleViewer)
	owner, recruiter, viewer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleViewer].Token
	admin := tenant.Users[api.RoleAdmin].Token
	company := a.createCompany(recruiter.Token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter.Token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	place := func(name string) api.Placement {
		app := a.addToJob(recruiter.Token, job.Id, a.createCandidate(recruiter.Token, map[string]any{"firstName": name}).Id)
		return a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", recruiter.Token, map[string]any{"startDate": "2026-12-01"}, http.StatusCreated)
	}
	p, bare := place("Siti"), place("Mei")
	offer := a.attached(recruiter.Token, "placement", p.Id, "Offer 8500 Siti.pdf", minimalPDF)
	counts := func(token string) map[string]int {
		var c api.AttachmentCounts
		a.request(http.MethodGet, "/v1/attachments/placement-counts", token, nil).JSON(&c)
		out := map[string]int{}
		for _, i := range c.Items {
			out[i.SubjectId] = i.Files
		}
		return out
	}
	assert.Equal(t, []string{"Offer 8500 Siti.pdf"}, a.attachments(recruiter.Token, "placement", p.Id))
	assert.Empty(t, a.attachments(recruiter.Token, "placement", bare.Id))
	assert.Equal(t, map[string]int{p.Id: 1}, counts(recruiter.Token), "those with none are left out")

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/attachments?subjectType=placement&subjectId="+p.Id, viewer, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments/"+offer.Id+"/file", viewer, nil).Status, "not even that there is one")
	assert.Empty(t, counts(viewer))
	assert.NotContains(t, adminText(t, `SELECT changes::text FROM audit_log WHERE action = 'placement.file_added' AND entity_id = $1`, p.Id), "8500",
		"its name, which may say who and for how much, is not in the audit log")

	noPlacements := []api.Permission{}
	for _, perm := range authz.PermissionsForRole(api.RoleAdmin) {
		if perm != api.PermissionPlacementsRead {
			noPlacements = append(noPlacements, perm)
		}
	}
	assert.Equal(t, map[string]int{p.Id: 1}, counts(admin))
	a.setRole(owner, "admin", map[string]any{"version": 0, "permissions": noPlacements, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Empty(t, counts(admin), "pay, but no placements")

	// By the database too: no row for one who sees placements but not their
	// pay, nor the other way round.
	ctx := context.Background()
	tx, err := testutil.Current.App.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	for perms, want := range map[string]int{"placements:read": 0, "placements:read,placements.fees:read": 0, "placements.fees:read,candidates.compensation:read": 0,
		"placements:read,placements.fees:read,candidates.compensation:read": 1} {
		_, err = tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.permissions', $2, true)`, tenant.ID, perms)
		require.NoError(t, err)
		var rows int
		require.NoError(t, tx.QueryRow(ctx, `SELECT count(*) FROM attachment`).Scan(&rows))
		assert.Equal(t, want, rows, perms)
	}

	// Someone who sees only their own candidates sees only theirs' files.
	require.NoError(t, tx.Rollback(ctx))
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	assert.Equal(t, map[string]int{p.Id: 1}, counts(recruiter.Token), "their own")
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE candidate SET owner_id = $1 WHERE tenant_id = $2`, tenant.Users[api.RoleOwner].ID, tenant.ID)
	require.NoError(t, err)
	assert.Empty(t, counts(recruiter.Token), "now a colleague's")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments/"+offer.Id+"/file", recruiter.Token, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments?subjectType=placement&subjectId="+p.Id, recruiter.Token, nil).Status)
}

func TestFilesGoWithTheirRecordFromTheBinAndFollowAMerge(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	token := tenant.Users[api.RoleOwner].Token
	keptCompany, gone := a.createCompany(token, map[string]any{"name": "Contoh Berhad"}), a.createCompany(token, map[string]any{"name": "Gone Berhad"})
	keep := a.createContact(token, map[string]any{"companyId": keptCompany.Id, "firstName": "Aisyah", "lastName": "Rahman"})
	twin := a.createContact(token, map[string]any{"companyId": keptCompany.Id, "firstName": "Rahman", "lastName": "Aisyah"})
	with := a.createContact(token, map[string]any{"companyId": gone.Id, "firstName": "Wen"})
	job := a.createJob(token, map[string]any{"companyId": gone.Id, "title": "Clerk"})

	a.attached(token, "contact", twin.Id, "card.pdf", minimalPDF)
	res := a.request(http.MethodPost, "/v1/contacts/"+keep.Id+"/merge", token, map[string]any{"duplicateId": twin.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"card.pdf"}, a.attachments(token, "contact", keep.Id), "the duplicate's files move to the contact kept")

	ofJob, ofContact := a.attached(token, "job", job.Id, "brief.txt", []byte("Two rounds")), a.attached(token, "contact", with.Id, "nda.txt", []byte("NDA"))
	keys := []string{storedKey(t, ofJob.Id), storedKey(t, ofContact.Id)}
	require.Equal(t, http.StatusCreated, a.bin(token, map[string]any{"kind": "company", "id": gone.Id}).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments/"+ofJob.Id+"/file", token, nil).Status, "in the Bin: not there")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/attachments?subjectType=contact&subjectId="+with.Id, token, nil).Status)

	purgeNow(t, a, tenant.ID)
	require.Empty(t, a.binList(token))
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM attachment WHERE tenant_id = $1`, tenant.ID), "the kept contact's")
	for _, key := range keys {
		_, err := a.deps.Files.Open(key)
		require.Error(t, err, "its stored file goes with it")
	}
}
