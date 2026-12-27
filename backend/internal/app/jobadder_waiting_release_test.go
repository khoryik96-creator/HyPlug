package app_test

// What Make live (the page's, and hp jobadder-release) and an import do with
// what someone changed on the Waiting list: a record left out, and what hangs
// off it, waits until it is put back and made live again; an edit stays
// through every newer export; hp jobadder-clear removes both. And that every
// reader of a record reads it as edited. Made-up data only.

import (
	"context"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// twoClients is two companies, each with a contact, a job naming them, a
// placement on it and an invoice.
func twoClients(northwindSite string) *jobaddertest.Export {
	e := syntheticJobAdder()
	e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"1001", "1002"}, []string{
		`{"companyId":1001,"name":"Northwind Trading Sdn Bhd","website":"` + northwindSite + `"}`, `{"companyId":1002,"name":"Bluewater Logistics"}`})
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"1101", "1102"}, []string{
		`{"contactId":1101,"firstName":"Dana","lastName":"Lim","email":"dana@northwind.example","company":{"companyId":1001,"name":"Northwind Trading Sdn Bhd"}}`,
		`{"contactId":1102,"firstName":"Arif","lastName":"Rahman","email":"arif@bluewater.example","company":{"companyId":1002}}`})
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"1401", "1402"}, []string{
		`{"jobId":1401,"jobTitle":"Warehouse Manager","company":{"companyId":1001,"name":"Northwind Trading Sdn Bhd"},"contact":{"contactId":1101}}`,
		`{"jobId":1402,"jobTitle":"Driver","company":{"companyId":1002},"contact":{"contactId":1102}}`})
	e.List("placements", "/placements", "/placements?Limit=100&Offset=0", []string{"1501", "1502"}, []string{
		`{"placementId":1501,"job":{"jobId":1401},"candidate":{"candidateId":7},"startDate":"2016-05-02"}`,
		`{"placementId":1502,"job":{"jobId":1402},"candidate":{"candidateId":8},"startDate":"2016-05-02"}`})
	e.Invoices("1401", `{"invoiceId":1,"invoiceNumber":"INV-1001","invoiceDate":"2016-05-16","amount":100,"currency":"MYR"}`)
	e.Invoices("1402", `{"invoiceId":2,"invoiceNumber":"INV-1002","invoiceDate":"2016-05-16","amount":100,"currency":"MYR"}`)
	return e
}

func TestWhatWasLeftOutOfMakeLiveGoesLiveOncePutBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	northwind := map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}}
	arif := map[string]any{"entity": "contacts", "ids": []string{waitingID(t, tenant.ID, "contacts", "1102")}}
	a.leaveOut(admin, northwind)
	a.leaveOut(admin, arif)
	a.edit(admin, waitingID(t, tenant.ID, "jobs", "1402"), setTo("title", "Lorry Driver"))

	// The page's Make live, by the queue: the other company, its job without its contact, placement and invoice.
	dry := a.releaseJobAdder(tenant.ID, true)
	assert.Equal(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, [4]int{1, 1, 0, 0}, dry.LeftOut)
	assert.Equal(t, [5]int{1, 0, 1, 1, 1}, [5]int{dry.Counts.Companies.Added, dry.Counts.Contacts.Added, dry.Counts.Jobs.Added, dry.Counts.Placements.Added, dry.Counts.Invoices.Updated})
	assert.Equal(t, [3]int{1, 1, 1}, [3]int{dry.Counts.Contacts.LeftOutWith, dry.Counts.Jobs.LeftOutWith, dry.Counts.Placements.LeftOutWith}, "waiting with their company")
	assert.Equal(t, [3]int{}, [3]int{dry.Counts.Contacts.LeftOut, dry.Counts.Jobs.LeftOut, dry.Counts.Placements.LeftOut}, "a release reads none left out itself")
	run := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "release"})
	require.Equal(t, http.StatusAccepted, run.Status, "%s", run.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, "1|0|1|1|1", liveFromJobAdder(t, tenant.ID))
	driver := recordTarget(t, tenant.ID, "jobs", "1402")
	assert.Equal(t, "Lorry Driver, none", adminText(t, `SELECT title || ', ' || coalesce(contact_id, 'none') FROM job_order WHERE id = $1`, driver))

	// A newer export makes nothing live of what waits, put back or not.
	newer := twoClients("https://new.northwind.example")
	newer.List("contacts", "/contacts", "/contacts?Limit=100&Offset=100", []string{"1103"}, []string{ // new, at the company left out
		`{"contactId":1103,"firstName":"Mei","lastName":"Tan","company":{"companyId":1001}}`})
	counts, err := a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.False(t, counts.Holding, "Make live ended the hold")
	assert.Equal(t, "1|0|1|1|1", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, [2]int{1, 1}, [2]int{counts.Companies.LeftOut, counts.Contacts.LeftOut}, "left out themselves: Northwind, Arif")
	assert.Equal(t, [2]int{1, 1}, [2]int{counts.Contacts.Held, counts.Contacts.LeftOutWith}, "Dana waits still, and Mei with her company, which is left out")
	a.putBack(admin, northwind)
	a.putBack(admin, arif)
	newest := twoClients("https://newest.northwind.example")
	newest.List("contacts", "/contacts", "/contacts?Limit=100&Offset=100", []string{"1104"}, []string{ // new, at a company put back that waits
		`{"contactId":1104,"firstName":"Farah","lastName":"Aziz","company":{"companyId":1001}}`})
	counts, err = a.importJobAdder(tenant.ID, newest, false)
	require.NoError(t, err)
	assert.Equal(t, "1|0|1|1|1", liveFromJobAdder(t, tenant.ID), "only a Make live does")
	assert.Equal(t, [2]int{3, 0}, [2]int{counts.Contacts.Held, counts.Contacts.LeftOutWith}, "nothing is left out any more: they wait")
	l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 4, Jobs: 1, Placements: 1}, l.Counts)

	// Made live again (the command): the company, with all that waited for it, and the job given its contact.
	released := a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, "2|4|2|2|2", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, 1, released.Counts.Jobs.Relinked)
	assert.Equal(t, recordTarget(t, tenant.ID, "contacts", "1102"), adminText(t, `SELECT coalesce(contact_id, 'none') FROM job_order WHERE id = $1`, driver))
	assert.Equal(t, recordTarget(t, tenant.ID, "companies", "1001")+" "+recordTarget(t, tenant.ID, "contacts", "1101"),
		adminText(t, `SELECT company_id || ' ' || contact_id FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "1401")))
	assert.Equal(t, "https://newest.northwind.example", adminText(t, `SELECT website FROM company WHERE id = $1`, recordTarget(t, tenant.ID, "companies", "1001")))
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.Equal(t, [2]api.JobadderWaitingCounts{}, [2]api.JobadderWaitingCounts{l.Counts, l.LeftOut})
}

func TestAJobAdderCompanyLeftOutThatIsInHyPlugIsLeftAsItIs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	here := a.createCompany(admin, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	northwind := waitingID(t, tenant.ID, "companies", "1001")
	r := a.opened(admin, northwind)
	assert.Equal(t, api.JobadderWaitingInHyplug{Id: here.Id, By: "name"}, r.InHyplug.MustGet())
	assert.True(t, a.opened(admin, waitingID(t, tenant.ID, "companies", "1002")).InHyplug.IsNull())

	a.leaveOut(admin, map[string]any{"entity": "companies", "ids": []string{northwind}})
	// One contact of it is wanted: put on the company in HyPlug.
	a.edit(admin, waitingID(t, tenant.ID, "contacts", "1101"), setTo("company", here.Id))
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, "Dana", adminText(t, `SELECT string_agg(first_name, ',') FROM contact WHERE company_id = $1`, here.Id))
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM job_order WHERE company_id = $1`, here.Id), "nothing else of JobAdder's is put on it")
	assert.Equal(t, "2 companies, 2 contacts, 1 jobs, 1 placements", counted(t, tenant.ID))
	assert.Equal(t, "none", adminText(t, `SELECT coalesce(website, 'none') FROM company WHERE id = $1`, here.Id))
}

// An edit decides which company and contact in HyPlug a record is, by the
// duplicate rules; those are then used as they are, and none is made beside them.
func TestAnEditedJobAdderRecordIsTheOneInHyPlugItMatches(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	here := a.createCompany(admin, map[string]any{"name": "Contoh Logistik Sdn Bhd"})
	farah := a.createContact(admin, map[string]any{"companyId": here.Id, "firstName": "Farah", "lastName": "Aziz", "email": "farah@contoh.example"})
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	bluewater, arif := waitingID(t, tenant.ID, "companies", "1002"), waitingID(t, tenant.ID, "contacts", "1102")
	assert.True(t, a.opened(admin, arif).InHyplug.IsNull())

	r := a.edit(admin, bluewater, setTo("name", "Contoh Logistik Sdn Bhd", "phone", "03-5555 1002"))
	assert.Equal(t, api.JobadderWaitingInHyplug{Id: here.Id, By: "name"}, r.InHyplug.MustGet())
	r = a.edit(admin, arif, setTo("email", "farah@contoh.example"))
	assert.Equal(t, api.JobadderWaitingInHyplug{Id: farah.Id, By: "email"}, r.InHyplug.MustGet())

	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, [2]string{here.Id, farah.Id}, [2]string{recordTarget(t, tenant.ID, "companies", "1002"), recordTarget(t, tenant.ID, "contacts", "1102")})
	assert.Equal(t, "Contoh Logistik Sdn Bhd|03-5555 1002|Farah Aziz", adminText(t, `SELECT c.name || '|' || coalesce(c.phone, 'no phone') || '|' || string_agg(ct.first_name || ' ' || ct.last_name, ',')
		FROM company c JOIN contact ct ON ct.company_id = c.id WHERE c.id = $1 GROUP BY c.id`, here.Id), "as it was in HyPlug, its empty phone filled in")
	assert.Equal(t, here.Id+" "+farah.Id, adminText(t, `SELECT company_id || ' ' || contact_id FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "1402")))
}

func TestANewerJobAdderExportKeepsEditsAndWhatIsLeftOut(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	export := func(name, site, title, town string) *jobaddertest.Export {
		e := syntheticJobAdder()
		e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"1001", "1002"}, []string{
			`{"companyId":1001,"name":"` + name + `","website":"` + site + `"}`, `{"companyId":1002,"name":"Bluewater Logistics","website":"` + site + `/2"}`})
		e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"1401"}, []string{
			`{"jobId":1401,"jobTitle":"` + title + `","company":{"companyId":1001},"location":{"name":"` + town + `"}}`})
		return e
	}
	_, err := a.holdJobAdder(tenant.ID, export("Northwind", "https://one.example", "Warehose Manger", "Klang"), false)
	require.NoError(t, err)
	northwind, job := waitingID(t, tenant.ID, "companies", "1001"), waitingID(t, tenant.ID, "jobs", "1401")
	bluewater := waitingID(t, tenant.ID, "companies", "1002")
	a.edit(admin, northwind, setTo("name", "Northwind Trading Sdn Bhd"))
	a.edit(admin, job, setTo("title", "Warehouse Manager"))
	a.leaveOut(admin, map[string]any{"entity": "companies", "ids": []string{bluewater}})

	_, err = a.holdJobAdder(tenant.ID, export("Northwind (Asia)", "https://two.example", "Store Manager", "Shah Alam"), false)
	require.NoError(t, err)
	r := a.opened(admin, northwind)
	assert.Equal(t, [3]string{"Northwind Trading Sdn Bhd", "Northwind (Asia)", "https://two.example"}, [3]string{formField(t, r, "name").Value.MustGet(),
		formField(t, r, "name").Sent.MustGet(), formField(t, r, "website").Value.MustGet()}, "the edited field wins, the others are the newer ones")
	l, _ := a.waiting(admin, url.Values{"entity": {"companies"}, "q": {"trading"}})
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, waitingNames(l))
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}, "view": {"left_out"}})
	require.Equal(t, []string{"Bluewater Logistics"}, waitingNames(l), "still left out")
	assert.Equal(t, "https://two.example/2", l.Items[0].Website.MustGet(), "and brought up to date")

	// Live, a newer export still loses to what was edited.
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, "Northwind Trading Sdn Bhd|https://two.example", adminText(t, `SELECT string_agg(name || '|' || website, ',') FROM company WHERE tenant_id = $1`, tenant.ID))
	live := func() string {
		return adminText(t, `SELECT title || '|' || location FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "1401"))
	}
	assert.Equal(t, "Warehouse Manager|Shah Alam", live())
	_, err = a.importJobAdder(tenant.ID, export("Northwind (Asia)", "https://two.example", "Shop Manager", "Ipoh"), false)
	require.NoError(t, err)
	assert.Equal(t, "Warehouse Manager|Ipoh", live())

	// Clearing the archive clears what never went live, left out or edited; the next export starts afresh.
	_, err = a.modules.Jobadder.Clear(context.Background(), jobadder.ClearOptions{Tenant: tenant.ID})
	require.NoError(t, err)
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}})
	assert.Equal(t, api.JobadderWaitingCounts{}, l.LeftOut)
	_, err = a.holdJobAdder(tenant.ID, export("Northwind", "https://one.example", "Warehose Manger", "Klang"), false)
	require.NoError(t, err)
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}})
	assert.Equal(t, []string{"Bluewater Logistics"}, waitingNames(l))
	assert.False(t, l.Items[0].Edited)
}

// Every query that reads a JobAdder record reads it as edited: record alone
// is read only to show what JobAdder sent, and by a release, which puts the
// edits in itself (rec.read).
func TestEveryReaderOfAJobAdderRecordReadsItAsEdited(t *testing.T) {
	t.Parallel()
	files, err := filepath.Glob("../../db/queries/jobadder*.sql")
	require.NoError(t, err)
	require.NotEmpty(t, files)
	allowed := map[string]bool{"GetJobadderWaiting": true, "JobadderHeldRecords": true, "JobadderEditsNaming": true, // sent; the release's; to put a moved edit in
		"JobadderCompanyNamesSetAside": true, "JobadderStayingWith": true} // beside its edited name, the one its contacts and jobs give
	comments, edited := regexp.MustCompile(`--[^\n]*`), regexp.MustCompile(`coalesce\((\w+\.)?edited_record, (\w+\.)?record\)`)
	alone, read := regexp.MustCompile(`(^|[^\w@])(\w+\.)?record\b`), 0
	for _, f := range files {
		text, err := os.ReadFile(f)
		require.NoError(t, err)
		for _, q := range strings.Split(string(text), "-- name: ")[1:] {
			name, body, _ := strings.Cut(q, " ")
			if !strings.Contains(body, "jobadder_record") || strings.Contains(body, "INSERT INTO jobadder_record ") {
				continue
			}
			body = comments.ReplaceAllString(body, "")
			read += len(edited.FindAllString(body, -1))
			body = strings.ReplaceAll(edited.ReplaceAllString(body, ""), "SET record = @record", "")
			body = regexp.MustCompile(`AS record\b`).ReplaceAllString(body, "")
			if !allowed[name] {
				assert.False(t, alone.MatchString(body), "%s in %s reads a record without its edits: read coalesce(edited_record, record)", name, filepath.Base(f))
			}
		}
	}
	assert.Greater(t, read, 5, "the readers are found")
}

// The columns of 00348 are added to a table full of records without writing
// one of them again, and an edit is what the record's keys are read from.
func TestTheWaitingEditsMigrationWritesNoRecordAgain(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	admin := testutil.Current.Admin
	_, err := admin.Exec(ctx, `CREATE SCHEMA waiting_edits_upgrade;
		CREATE TABLE waiting_edits_upgrade.jobadder_record (id text PRIMARY KEY, tenant_id text NOT NULL DEFAULT 'ten_x', entity text NOT NULL, record text NOT NULL, target_id text, left_out text);
		INSERT INTO waiting_edits_upgrade.jobadder_record (id, entity, record, target_id, left_out) SELECT 'jar_' || lpad(n::text, 5, '0'), 'contacts', '{"contactId":' || n || ',"firstName":"Dana","lastName":"Lim"}', NULL,
			CASE n % 3 WHEN 0 THEN 'held' WHEN 1 THEN 'triaged' ELSE 'no_company' END FROM generate_series(1, 300) n;
		INSERT INTO waiting_edits_upgrade.jobadder_record (id, entity, record, target_id, left_out) VALUES ('jar_live', 'companies', '{"companyId":1001,"name":"Northwind Trading"}', 'comp_x', NULL)`)
	require.NoError(t, err)
	u, err := url.Parse(testutil.Current.AdminURL)
	require.NoError(t, err)
	q := u.Query()
	q.Set("search_path", "waiting_edits_upgrade")
	u.RawQuery = q.Encode()
	files := fstest.MapFS{}
	migrate := func(name string) {
		names, err := fs.Glob(db.Migrations(), name)
		require.NoError(t, err)
		require.Len(t, names, 1)
		file, err := fs.ReadFile(db.Migrations(), names[0])
		require.NoError(t, err)
		files[names[0]] = &fstest.MapFile{Data: file}
		require.NoError(t, database.Migrate(ctx, u.String(), files))
	}
	written := func() string {
		return adminText(t, `SELECT md5(string_agg(ctid::text || xmin::text, ',' ORDER BY id)) FROM waiting_edits_upgrade.jobadder_record WHERE $1 = ''`, "")
	}
	migrate("*_jobadder_waiting_list.sql")
	before := written()
	migrate("*_jobadder_waiting_edits.sql")
	assert.Equal(t, before, written(), "no record is written again")

	_, err = admin.Exec(ctx, `UPDATE waiting_edits_upgrade.jobadder_record SET edits = '{}', edited_record = '{"firstName":"Farah","lastName":"Aziz"}' WHERE id = 'jar_00003'`)
	require.NoError(t, err)
	assert.Equal(t, "farah aziz", adminText(t, `SELECT list_name FROM waiting_edits_upgrade.jobadder_record WHERE id = $1`, "jar_00003"))
	aside := `UPDATE waiting_edits_upgrade.jobadder_record SET set_aside_at = now(), set_aside_by = 'usr_x', set_aside_change = 'jlo_01jbz6w0m0k8q9x2r3s4t5v6w7' WHERE id = '`
	for id, ok := range map[string]bool{"jar_00003": true, "jar_00001": true, "jar_00002": false, "jar_live": false} { // only one that waits is left out
		_, err = admin.Exec(ctx, aside+id+"'")
		assert.Equal(t, ok, err == nil, "%s: %v", id, err)
	}
	_, err = admin.Exec(ctx, `UPDATE waiting_edits_upgrade.jobadder_record SET target_id = 'cont_x', left_out = NULL WHERE id = 'jar_00003'`)
	assert.Error(t, err, "and it is never made live")
}
