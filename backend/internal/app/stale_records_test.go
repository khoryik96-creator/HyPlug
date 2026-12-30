package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Stale records: contacts and companies nobody touched for a year are listed
// apart (?stale=true); a note, a reply, an edit or a job touches them again, and a
// contact touched touches their company; automatic work does not.
func TestRecordsNobodyTouchedForAYearAreListedApart(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	maju := a.createCompany(token, map[string]any{"name": "Maju Teknologi"})
	fresh := a.createCompany(token, map[string]any{"name": "Contoh Berhad"})
	aisyah := a.createContact(token, map[string]any{"companyId": maju.Id, "firstName": "Aisyah", "lastName": "Rahman"})
	age := func() {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE contact SET touched_at = now() - interval '400 days' WHERE id = $1`, aisyah.Id)
		require.NoError(t, err)
		_, err = testutil.Current.Admin.Exec(ctx, `UPDATE company SET touched_at = now() - interval '400 days' WHERE id = $1`, maju.Id)
		require.NoError(t, err)
	}
	staleContacts := func() []string {
		var page api.ContactPage
		res := a.request(http.MethodGet, "/v1/contacts?stale=true", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&page)
		var ids []string
		for _, c := range page.Items {
			ids = append(ids, c.Id)
		}
		return ids
	}
	staleCompanies := func() []string {
		var page api.CompanyPage
		res := a.request(http.MethodGet, "/v1/companies?stale=true", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&page)
		var ids []string
		for _, c := range page.Items {
			ids = append(ids, c.Id)
		}
		return ids
	}

	assert.Empty(t, staleContacts(), "just created")
	age()
	assert.Equal(t, []string{aisyah.Id}, staleContacts())
	assert.Equal(t, []string{maju.Id}, staleCompanies(), "not the company touched lately")
	var all api.ContactPage
	a.request(http.MethodGet, "/v1/contacts", token, nil).JSON(&all)
	require.Len(t, all.Items, 1)
	var aged time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT touched_at FROM contact WHERE id = $1`, aisyah.Id).Scan(&aged))
	assert.False(t, all.Items[0].TouchedAt.IsZero(), "each row says when it was last touched")
	assert.WithinDuration(t, aged, all.Items[0].TouchedAt, time.Millisecond, "the aged value, not when it was updated")

	// A note on the contact: they and their company are touched.
	note := a.mustNote(token, map[string]any{"subjectType": "contact", "subjectId": aisyah.Id, "body": "Called; hiring again in Q1."})
	assert.Empty(t, staleContacts())
	assert.Empty(t, staleCompanies())

	// A reply under it (1.305.0): someone is at work on them again.
	age()
	require.NotEmpty(t, staleContacts())
	a.mustReply(token, note.Id, "I will send her two CVs.")
	assert.Empty(t, staleContacts())
	assert.Empty(t, staleCompanies())

	// An edit of the contact.
	age()
	var got api.Contact
	a.request(http.MethodGet, "/v1/contacts/"+aisyah.Id, token, nil).JSON(&got)
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/contacts/"+aisyah.Id, token, map[string]any{"version": got.Version, "title": "HR Manager"}).Status)
	assert.Empty(t, staleContacts())
	assert.Empty(t, staleCompanies())

	// A job for the company, naming the contact.
	age()
	job := a.createJob(token, map[string]any{"companyId": maju.Id, "contactId": aisyah.Id, "title": "Senior Accountant"})
	assert.Empty(t, staleContacts())
	assert.Empty(t, staleCompanies())

	// A change to that job.
	age()
	res := a.request(http.MethodPatch, "/v1/jobs/"+job.Id, token, map[string]any{"version": job.Version, "status": "on_hold"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, staleContacts())
	assert.Empty(t, staleCompanies())

	// An edit of the company itself.
	age()
	var company api.Company
	a.request(http.MethodGet, "/v1/companies/"+maju.Id, token, nil).JSON(&company)
	res = a.request(http.MethodPatch, "/v1/companies/"+maju.Id, token, map[string]any{"version": company.Version, "city": "Kuala Lumpur"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, []string{aisyah.Id}, staleContacts(), "not its people")
	assert.Empty(t, staleCompanies())

	// Automatic work (the email check run when a contact is added, the
	// monthly re-check, a sync) changes the row but is not a touch.
	nur := a.createContact(token, map[string]any{"companyId": fresh.Id, "firstName": "Nur", "lastName": "Hassan", "email": "nur@contoh.test"})
	age()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE contact SET touched_at = now() - interval '400 days' WHERE id = $1`, nur.Id)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE company SET touched_at = now() - interval '400 days' WHERE id = $1`, fresh.Id)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID) // the mailbox check of Nur's address
	var checked int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT count(*) FROM contact_mailbox_check WHERE contact_id = $1 AND status <> 'checking'`, nur.Id).Scan(&checked))
	require.Equal(t, 1, checked, "the automatic check ran")
	assert.ElementsMatch(t, []string{aisyah.Id, nur.Id}, staleContacts())
	assert.True(t, slices.Contains(staleCompanies(), fresh.Id), "nor is it a touch of their company")
}
