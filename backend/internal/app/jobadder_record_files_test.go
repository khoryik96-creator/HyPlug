package app_test

// The files JobAdder keeps of a contact, a job or a placement (1.301.0): put
// with it in HyPlug when it is made live, or by the next import when it was
// already, once each; a placement's only for those who may see its pay.
// Made-up data only.

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// recordsWithFiles is twoClients with files: Dana's signed terms and card,
// the Warehouse Manager job's brief, and the offer letter of the placement
// on it; one of the Driver job.
func recordsWithFiles() *jobaddertest.Export {
	e := twoClients("https://northwind.example")
	e.ContactFile("1101", "11", "Signed terms.pdf", pdf, []byte("%PDF-1.4 dana terms"), `{"attachmentId":11,"type":"Terms","fileName":"Signed terms.pdf","createdAt":"2019-03-04T02:00:00Z"}`)
	e.ContactFile("1101", "12", "card.bin", "", []byte{0, 1, 2}, `{"attachmentId":12,"type":"Other","fileName":"card.bin","createdAt":"2018-01-02T02:00:00Z"}`)
	e.JobFile("1401", "11", "Brief.docx", "", []byte("PK brief"), `{"attachmentId":11,"type":"JobDescription","fileName":"Brief.docx"}`)
	e.JobFile("1402", "13", "Routes.pdf", pdf, []byte("%PDF-1.4 routes"), `{"attachmentId":13,"type":"Other","fileName":"Routes.pdf"}`)
	e.PlacementFile("1501", "14", "Offer Aina 8500.pdf", pdf, []byte("%PDF-1.4 offer"), `{"attachmentId":14,"type":"FormattedResume","fileName":"Offer Aina 8500.pdf"}`)
	return e
}

// filesNow are all files kept with a tenant's records: "job Brief.docx" each.
func filesNow(t *testing.T, tenantID string) string {
	return adminText(t, `SELECT coalesce(string_agg(subject_type || ' ' || file_name, ', ' ORDER BY subject_type, file_name COLLATE "C"), 'none') FROM attachment WHERE tenant_id = $1`, tenantID)
}

const allOfThem = "contact Signed terms.pdf, contact card.bin, job Brief.docx, job Routes.pdf, placement Offer Aina 8500.pdf"

func TestJobAddersFilesOfContactsJobsAndPlacementsComeWithThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	held, err := a.holdJobAdder(tenant.ID, recordsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, [2]int{5, 0}, [2]int{held.RecordFiles.Added, held.RecordFiles.NoOwner})
	assert.Zero(t, held.Given)
	assert.Equal(t, "none", filesNow(t, tenant.ID), "held in the archive")

	// The Waiting list says what comes with each.
	r := a.opened(owner, waitingID(t, tenant.ID, "contacts", "1101"))
	assert.ElementsMatch(t, []api.JobadderRecordFile{{Name: "Signed terms.pdf", Section: "files", SizeBytes: 19}, {Name: "card.bin", Section: "files", SizeBytes: 3}}, r.Files)
	jobs, _ := a.waiting(owner, url.Values{"entity": {"jobs"}})
	for _, j := range jobs.Items {
		assert.Equal(t, 1, j.Files, j.Name)
	}
	offer := waitingID(t, tenant.ID, "placements", "1501")
	assert.Len(t, a.opened(owner, offer).Files, 1)
	less := []api.Permission{}
	for _, p := range authz.PermissionsForRole(api.RoleAdmin) {
		if p != api.PermissionPlacementsFeesRead {
			less = append(less, p)
		}
	}
	a.setRole(owner, "admin", map[string]any{"version": 0, "permissions": less, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Empty(t, a.opened(admin, offer).Files, "a placement's show pay")
	assert.Len(t, a.opened(admin, waitingID(t, tenant.ID, "contacts", "1101")).Files, 2)

	dry := a.releaseJobAdder(tenant.ID, true)
	assert.Equal(t, "none", filesNow(t, tenant.ID))
	did := a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, dry.Counts.Given, did.Counts.Given, "a dry run counts what the run does")
	assert.Equal(t, [4]int{2, 2, 1, 0}, [4]int{did.Counts.Given.Contacts, did.Counts.Given.Jobs, did.Counts.Given.Placements, did.Counts.Given.NotPlaced})
	assert.Equal(t, allOfThem, filesNow(t, tenant.ID))

	// With the record, what it was in JobAdder and when it was added there.
	dana, job, placement := recordTarget(t, tenant.ID, "contacts", "1101"), recordTarget(t, tenant.ID, "jobs", "1401"), recordTarget(t, tenant.ID, "placements", "1501")
	var list api.AttachmentList
	a.request(http.MethodGet, "/v1/attachments?subjectType=contact&subjectId="+dana, admin, nil).JSON(&list)
	require.Len(t, list.Items, 2)
	terms, card := list.Items[0], list.Items[1]
	assert.Equal(t, []string{"Signed terms.pdf", "Terms", pdf, "jobadder", "2019-03-04"},
		[]string{terms.FileName, terms.SourceType.MustGet(), terms.ContentType, string(terms.ImportedFrom.MustGet()), terms.CreatedAt.UTC().Format("2006-01-02")})
	assert.True(t, terms.CreatedByName.IsNull())
	assert.True(t, card.SourceType.IsNull(), "Other says nothing")
	file := a.request(http.MethodGet, "/v1/attachments/"+terms.Id+"/file", admin, nil)
	assert.Equal(t, "%PDF-1.4 dana terms", string(file.Body))
	assert.Equal(t, "Job description", adminText(t, `SELECT source_type FROM attachment WHERE subject_id = $1`, job))
	assert.Equal(t, []string{"Offer Aina 8500.pdf"}, a.attachments(owner, "placement", placement))
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/attachments?subjectType=placement&subjectId="+placement, admin, nil).Status)
	assert.NotContains(t, adminText(t, `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND entity_id = $2`, tenant.ID, placement), "8500")

	// Once: another import gives nothing again, also what someone deleted since; a newer export's file goes there too.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/attachments/"+terms.Id, admin, nil).Status)
	newer := recordsWithFiles()
	newer.JobFile("1402", "15", "Licence.pdf", pdf, []byte("%PDF-1.4 licence"), `{"attachmentId":15,"type":"Other"}`)
	again, err := a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, [2]int{1, 5}, [2]int{again.RecordFiles.Added, again.RecordFiles.Unchanged})
	assert.Equal(t, [3]int{0, 1, 0}, [3]int{again.Given.Contacts, again.Given.Jobs, again.Given.Placements})
	assert.Equal(t, strings.ReplaceAll(strings.ReplaceAll(allOfThem, "contact Signed terms.pdf, ", ""), "job Routes.pdf", "job Licence.pdf, job Routes.pdf"), filesNow(t, tenant.ID))
}

func TestThoseMadeLiveBeforeGetTheirFilesByTheNextImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, twoClients("https://northwind.example"), false) // as before 1.301.0: no files
	require.NoError(t, err)
	dana := recordTarget(t, tenant.ID, "contacts", "1101")
	res := a.bin(admin, map[string]any{"kind": "contact", "id": dana})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	dry, err := a.importJobAdder(tenant.ID, recordsWithFiles(), true)
	require.NoError(t, err)
	did, err := a.importJobAdder(tenant.ID, recordsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, dry.Given, did.Given, "a dry run counts what the run does")
	assert.Equal(t, "job Brief.docx, job Routes.pdf, placement Offer Aina 8500.pdf", filesNow(t, tenant.ID), "those of one in the Bin wait")

	require.Len(t, a.binList(admin), 1)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+a.binList(admin)[0].Id+"/restore", admin, nil).Status)
	did, err = a.importJobAdder(tenant.ID, recordsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, 2, did.Given.Contacts, "until it is restored")
	assert.Equal(t, allOfThem, filesNow(t, tenant.ID))
}

func TestMakingOneJobLiveGivesOnlyItsFiles(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, recordsWithFiles(), false)
	require.NoError(t, err)
	a.makeLive(admin, tenant.ID, map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1002")}})
	assert.Equal(t, "none", filesNow(t, tenant.ID))
	run := a.makeLive(admin, tenant.ID, map[string]any{"entity": "jobs", "ids": []string{waitingID(t, tenant.ID, "jobs", "1402")}})
	assert.Equal(t, "job Routes.pdf", filesNow(t, tenant.ID))
	assert.InDelta(t, 1, run.Summary["recordFilesGiven"].(map[string]any)["jobs"], 0)
}

func TestAContactMergedSinceStillGetsTheirFilesFromJobAdder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	keep := a.createContact(admin, map[string]any{"companyId": recordTarget(t, tenant.ID, "companies", "1001"), "firstName": "Dana", "lastName": "Lim"})
	res := a.request(http.MethodPost, "/v1/contacts/"+keep.Id+"/merge", admin, map[string]any{"duplicateId": recordTarget(t, tenant.ID, "contacts", "1101"), "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	_, err = a.importJobAdder(tenant.ID, recordsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, []string{"Signed terms.pdf", "card.bin"}, a.attachments(admin, "contact", keep.Id))
}

// A candidate deleted for good takes their placement's files along, in the
// archive and in HyPlug: an offer letter is about them. Nothing brings them back.
func TestSomeoneDeletedForGoodTakesTheirPlacementsFilesAlong(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	account := func() *jobaddertest.Export {
		e := jobAdderAccount()
		e.PlacementFile("801", "21", "Offer Aina.pdf", pdf, []byte("%PDF-1.4 offer"), `{"attachmentId":21,"type":"Other","fileName":"Offer Aina.pdf"}`)
		e.PlacementFile("802", "22", "Offer of another.pdf", pdf, []byte("%PDF-1.4 another"), `{"attachmentId":22,"type":"Other","fileName":"Offer of another.pdf"}`)
		return e
	}
	_, err := a.importJobAdder(tenant.ID, account(), false)
	require.NoError(t, err)
	require.Equal(t, "placement Offer Aina.pdf, placement Offer of another.pdf", filesNow(t, tenant.ID))
	hers := recordTarget(t, tenant.ID, "placements", "801")
	keys := splitKeys(adminText(t, `SELECT (SELECT string_agg(storage_key, ',') FROM attachment WHERE subject_id = $1) || ',' ||
		(SELECT string_agg(f.storage_key, ',') FROM jobadder_file f JOIN jobadder_record r ON r.id = f.record_id WHERE r.target_id = $1)`, hers))
	require.Len(t, keys, 2)

	brought := a.bringIn(admin, archivePerson(t, tenant.ID, "7"))
	res := a.bin(admin, map[string]any{"kind": "candidate", "id": brought.CandidateId})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)
	assert.Equal(t, "placement Offer of another.pdf", filesNow(t, tenant.ID))
	for _, key := range keys {
		_, err := a.deps.Files.Open(key)
		require.Error(t, err, "the stored file %s is removed", key)
	}

	again, err := a.importJobAdder(tenant.ID, account(), false)
	require.NoError(t, err)
	assert.Equal(t, [2]int{0, 1}, [2]int{again.RecordFiles.Added, again.RecordFiles.NoOwner})
	assert.Equal(t, "placement Offer of another.pdf", filesNow(t, tenant.ID))
}
