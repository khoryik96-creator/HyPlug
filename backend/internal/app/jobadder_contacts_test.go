package app_test

// Cleaning up the migrated JobAdder contacts (1.226.0): hp jobadder-contacts
// scores every archive contact not yet live and gives it a bucket (keep,
// check, moved, dead), and hp jobadder-release -contacts keep,check makes
// only those buckets live; the rest stay in the archive, through later
// imports, until a release takes them. Made-up data only.

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// contactsToTriage is a company with four contacts: one current (keep), one
// with a personal email (check), one who gave jobs years ago at a domain that
// no longer receives mail (moved) and one with nothing for years (dead).
func contactsToTriage() *jobaddertest.Export {
	e := syntheticJobAdder()
	e.Detail("companies", "/companies/{companyId}", "/companies/901", "901",
		`{"companyId":901,"name":"Kebun Hijau Sdn Bhd","website":"https://www.kebunhijau.example","createdAt":"2014-01-01T00:00:00Z"}`)
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"911", "912", "913", "914"}, []string{
		`{"contactId":911,"firstName":"Nurul","lastName":"Huda","email":"nurul@kebunhijau.example","company":{"companyId":901},"updatedAt":"2023-11-01T00:00:00Z"}`,
		`{"contactId":912,"firstName":"Daniel","lastName":"Lim","email":"daniel.lim@gmail.com","company":{"companyId":901},"updatedAt":"2023-10-01T00:00:00Z"}`,
		`{"contactId":913,"firstName":"Priya","lastName":"Nair","email":"priya@kebunlama.nomail.test","company":{"companyId":901},"createdAt":"2015-01-01T00:00:00Z"}`,
		`{"contactId":914,"firstName":"Ahmad","lastName":"Zaki","email":"ahmad@kebunhijau.example","company":{"companyId":901},"createdAt":"2015-03-01T00:00:00Z"}`})
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/921", "921",
		`{"jobId":921,"jobTitle":"Estate Manager","company":{"companyId":901},"contact":{"contactId":913},"status":{"name":"Closed","active":false},"createdAt":"2016-02-01T00:00:00Z"}`)
	e.Detail("placements", "/placements/{placementId}", "/placements/931", "931",
		`{"placementId":931,"job":{"jobId":921},"candidate":{"candidateId":7},"startDate":"2016-05-02","createdAt":"2016-04-20T00:00:00Z"}`)
	return e
}

func (a *testApp) scoreJobAdderContacts(tenantID string, dry bool) jobadder.HealthReport {
	a.t.Helper()
	now := time.Date(2024, 1, 15, 0, 0, 0, 0, time.UTC)
	r, err := a.modules.Jobadder.ScoreContacts(context.Background(), jobadder.HealthOptions{Tenant: tenantID,
		Rules: jobadder.DefaultHealthRules(now), DryRun: dry})
	require.NoError(a.t, err)
	return r
}

// contactBucket is a JobAdder contact's kept bucket and score.
func contactBucket(t *testing.T, tenantID, jobadderID string) string {
	return adminText(t, `SELECT coalesce((SELECT h.bucket || '|' || h.email_status FROM jobadder_contact_health h
		JOIN jobadder_record r ON r.id = h.record_id WHERE r.tenant_id = $1 AND r.entity = 'contacts' AND r.jobadder_id = $2), '')`, tenantID, jobadderID)
}

func TestJobAdderContactsScoredAndReleasedByBucket(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.holdJobAdder(tenant.ID, contactsToTriage(), false)
	require.NoError(t, err)

	dry := a.scoreJobAdderContacts(tenant.ID, true)
	assert.Equal(t, 4, dry.Scored)
	assert.Equal(t, map[string]int{"keep": 1, "check": 1, "moved": 1, "dead": 1}, dry.Buckets)
	assert.Equal(t, "", contactBucket(t, tenant.ID, "911"), "a dry run keeps nothing")

	report := a.scoreJobAdderContacts(tenant.ID, false)
	assert.Equal(t, dry.Buckets, report.Buckets)
	assert.Equal(t, 3, report.Domains, "each domain asked once: the company, gmail.com and the gone one")
	assert.Equal(t, []jobadder.Counted{{What: "Kebun Hijau Sdn Bhd", Count: 2}}, report.Companies)
	assert.Equal(t, "keep|valid", contactBucket(t, tenant.ID, "911"))
	assert.Equal(t, "check|valid", contactBucket(t, tenant.ID, "912"))
	assert.Equal(t, "moved|invalid", contactBucket(t, tenant.ID, "913"), "gave a job and a placement; their domain is gone")
	assert.Equal(t, "dead|valid", contactBucket(t, tenant.ID, "914"))
	assert.Equal(t, "1|2016-05-02", adminText(t, `SELECT h.placements || '|' || h.last_active FROM jobadder_contact_health h
		JOIN jobadder_record r ON r.id = h.record_id WHERE r.tenant_id = $1 AND r.jobadder_id = '913' AND r.entity = 'contacts'`, tenant.ID))
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.contacts_scored'`, tenant.ID))
	again := a.scoreJobAdderContacts(tenant.ID, false)
	assert.Equal(t, 4, again.Scored, "scoring again replaces the scores")
	assert.Equal(t, "4", adminText(t, `SELECT count(*)::text FROM jobadder_contact_health WHERE tenant_id = $1`, tenant.ID))

	// The release takes keep and check; moved and dead stay in the archive.
	r, err := a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"keep", "check"}})
	require.NoError(t, err)
	assert.Equal(t, [2]int{2, 2}, [2]int{r.Counts.Contacts.Added, r.Counts.Contacts.Triaged})
	assert.Equal(t, 4, r.ContactsScored)
	assert.Equal(t, "2", adminText(t, `SELECT changes->'contacts'->>'triaged' FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.released'`, tenant.ID),
		"the contacts kept back are in the release's audit")
	live := func() string {
		return adminText(t, `SELECT coalesce(string_agg(first_name, ',' ORDER BY first_name), '') FROM contact WHERE tenant_id = $1 AND imported_from IS NOT NULL`, tenant.ID)
	}
	assert.Equal(t, "Daniel,Nurul", live())
	assert.Equal(t, "Estate Manager|", adminText(t, `SELECT title || '|' || coalesce(contact_id::text, '') FROM job_order WHERE tenant_id = $1 AND imported_from IS NOT NULL`, tenant.ID),
		"the job is made without its contact, who is not live")
	assert.Equal(t, "2", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND left_out = 'triaged'`, tenant.ID))

	// A later import keeps them in the archive.
	c, err := a.importJobAdder(tenant.ID, contactsToTriage(), false)
	require.NoError(t, err)
	assert.Equal(t, [2]int{0, 2}, [2]int{c.Contacts.Added, c.Contacts.Triaged})
	assert.Equal(t, "Daniel,Nurul", live())

	// A dry run of a release of every bucket counts them, and writes nothing.
	r, err = a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, DryRun: true})
	require.NoError(t, err)
	assert.Equal(t, [2]int{2, 2}, [2]int{r.Contacts, r.Counts.Contacts.Added})
	assert.Equal(t, "Daniel,Nurul", live())

	// Releasing every bucket makes them live.
	r, err = a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID})
	require.NoError(t, err)
	assert.Equal(t, [2]int{2, 0}, [2]int{r.Counts.Contacts.Added, r.Counts.Contacts.Triaged})
	assert.Equal(t, "Ahmad,Daniel,Nurul,Priya", live())
	assert.Equal(t, 1, r.Counts.Jobs.Relinked)
	assert.Equal(t, "Estate Manager|Priya", adminText(t, `SELECT j.title || '|' || c.first_name FROM job_order j JOIN contact c ON c.id = j.contact_id
		WHERE j.tenant_id = $1 AND j.imported_from IS NOT NULL`, tenant.ID), "the job is given its contact, released now")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_contact_health WHERE tenant_id = $1`, tenant.ID),
		"the scores of contacts made live are dropped")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND left_out = 'triaged'`, tenant.ID))
	assert.Equal(t, 0, a.scoreJobAdderContacts(tenant.ID, true).Scored, "live contacts are never scored")
}

func TestJobAdderReleaseWithoutScoresTakesEveryContact(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.holdJobAdder(tenant.ID, contactsToTriage(), false)
	require.NoError(t, err)
	r, err := a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"keep"}})
	require.NoError(t, err)
	assert.Equal(t, [2]int{4, 0}, [2]int{r.Counts.Contacts.Added, r.Counts.Contacts.Triaged}, "contacts never scored go live as before")
	assert.Zero(t, r.ContactsScored)
}

func TestJobAdderReleaseRefusesScoresOlderThanTheRecords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.holdJobAdder(tenant.ID, contactsToTriage(), false)
	require.NoError(t, err)
	a.scoreJobAdderContacts(tenant.ID, false)
	assert.Equal(t, "dead|valid", contactBucket(t, tenant.ID, "914"))

	newer := contactsToTriage()
	newer.Detail("contacts", "/contacts/{contactId}", "/contacts/914", "914",
		`{"contactId":914,"firstName":"Ahmad","lastName":"Zaki","email":"ahmad@kebunhijau.example","company":{"companyId":901},"createdAt":"2015-03-01T00:00:00Z","updatedAt":"2023-12-01T00:00:00Z"}`)
	_, err = a.holdJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	_, err = a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"keep", "check"}})
	require.ErrorContains(t, err, "1 contacts are new or changed since they were scored: run hp jobadder-contacts again first")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM contact WHERE tenant_id = $1 AND imported_from IS NOT NULL`, tenant.ID), "nothing made live")

	a.scoreJobAdderContacts(tenant.ID, false)
	assert.Equal(t, "keep|valid", contactBucket(t, tenant.ID, "914"), "scored again on the newer record")
	r, err := a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"keep", "check"}})
	require.NoError(t, err)
	assert.Equal(t, [2]int{3, 1}, [2]int{r.Counts.Contacts.Added, r.Counts.Contacts.Triaged})
}
