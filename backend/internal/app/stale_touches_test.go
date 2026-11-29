package app_test

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// What counts as a touch of a contact or company (stale records, 00206),
// beyond notes and edits (stale_records_test.go).

// age makes records look untouched for over a year.
func age(t *testing.T, table string, ids ...string) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(),
		`UPDATE `+table+` SET touched_at = now() - interval '400 days' WHERE id = ANY($1)`, ids)
	require.NoError(t, err)
}

// touchedLately reports whether someone touched the record in the last hour.
func touchedLately(t *testing.T, table, id string) bool {
	t.Helper()
	var lately bool
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT touched_at > now() - interval '1 hour' FROM `+table+` WHERE id = $1`, id).Scan(&lately))
	return lately
}

func TestEmailsToContactsTouchThemAndTheirCompanies(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	maju := a.createCompany(token, map[string]any{"name": "Maju Teknologi"})
	contoh := a.createCompany(token, map[string]any{"name": "Contoh Berhad"})
	aisyah := a.createContact(token, map[string]any{"companyId": maju.Id, "firstName": "Aisyah", "email": "aisyah@maju.test"})
	farid := a.createContact(token, map[string]any{"companyId": maju.Id, "firstName": "Farid", "email": "farid@maju.test"})
	lee := a.createContact(token, map[string]any{"companyId": contoh.Id, "firstName": "Lee", "email": "lee@contoh.test"})
	ageAll := func() {
		age(t, "contact", aisyah.Id, farid.Id, lee.Id)
		age(t, "company", maju.Id, contoh.Id)
	}

	// One email, from HyPlug's composer.
	ageAll()
	res := a.request(http.MethodPost, "/v1/emails", token, map[string]any{
		"to": []string{"aisyah@maju.test"}, "subject": "Catching up", "bodyHtml": "<p>Dear Aisyah,</p>",
		"contactId": aisyah.Id, "timeZone": "Asia/Kuala_Lumpur",
	})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	assert.True(t, touchedLately(t, "contact", aisyah.Id), "the contact written to")
	assert.True(t, touchedLately(t, "company", maju.Id), "and their company")
	assert.False(t, touchedLately(t, "contact", farid.Id))
	assert.False(t, touchedLately(t, "company", contoh.Id))

	// One email to each, several at the same company.
	ageAll()
	res = a.request(http.MethodPost, "/v1/email-batches", token, map[string]any{
		"recipients": []map[string]any{{"contactId": lee.Id}, {"contactId": farid.Id}, {"contactId": aisyah.Id}},
		"subject":    "A shortlist for [First name]", "bodyHtml": "<p>Hi [First name],</p>",
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var sent api.EmailBatchResult
	res.JSON(&sent)
	require.Equal(t, 3, sent.Sent)
	for _, id := range []string{aisyah.Id, farid.Id, lee.Id} {
		assert.True(t, touchedLately(t, "contact", id), id)
	}
	assert.True(t, touchedLately(t, "company", maju.Id))
	assert.True(t, touchedLately(t, "company", contoh.Id))
}

// A record touched today is not written again by the next touch: busy
// records are not locked and rewritten by every email and note.
func TestASecondTouchTheSameDayWritesNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	maju := a.createCompany(token, map[string]any{"name": "Maju Teknologi"})
	aisyah := a.createContact(token, map[string]any{"companyId": maju.Id, "firstName": "Aisyah"})
	set := func(ago string) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE contact SET touched_at = now() - $2::interval WHERE id = $1`, aisyah.Id, ago)
		require.NoError(t, err)
		_, err = testutil.Current.Admin.Exec(ctx, `UPDATE company SET touched_at = now() - $2::interval WHERE id = $1`, maju.Id, ago)
		require.NoError(t, err)
	}
	// The row's version (xmin changes on every write) and when it was touched.
	state := func(table, id string) (version string, touched time.Time) {
		t.Helper()
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT xmin::text, touched_at FROM `+table+` WHERE id = $1`, id).Scan(&version, &touched))
		return version, touched
	}
	note := func() {
		t.Helper()
		require.Equal(t, http.StatusCreated, a.request(http.MethodPost, "/v1/notes", token, map[string]any{
			"subjectType": "contact", "subjectId": aisyah.Id, "body": "Called again.",
		}).Status)
	}

	set("2 hours")
	contactBefore, contactAt := state("contact", aisyah.Id)
	companyBefore, companyAt := state("company", maju.Id)
	note()
	contactAfter, contactAt2 := state("contact", aisyah.Id)
	companyAfter, companyAt2 := state("company", maju.Id)
	assert.Equal(t, contactBefore, contactAfter, "the contact's row is not written")
	assert.Equal(t, companyBefore, companyAfter, "nor the company's")
	assert.True(t, contactAt.Equal(contactAt2))
	assert.True(t, companyAt.Equal(companyAt2))

	set("25 hours") // a day on, a touch counts again
	note()
	assert.True(t, touchedLately(t, "contact", aisyah.Id))
	assert.True(t, touchedLately(t, "company", maju.Id))
}

func TestAJobsOwnerAndSalaryChangesTouchItsCompany(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	maju := a.createCompany(owner, map[string]any{"name": "Maju Teknologi"})
	job := a.createJob(owner, map[string]any{"companyId": maju.Id, "title": "Senior Accountant"})

	age(t, "company", maju.Id)
	res := a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/owner", owner, map[string]any{"ownerId": tenant.Users[api.RoleRecruiter].ID})
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	assert.True(t, touchedLately(t, "company", maju.Id), "the job given to another recruiter")

	age(t, "company", maju.Id)
	res = a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/salary", owner, map[string]any{
		"expectedVersion": 0, "range": map[string]any{"min": "9000", "currency": "MYR", "period": "month"},
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, touchedLately(t, "company", maju.Id), "the job's salary budget set")
}

// Mail sent from Outlook Mail touches the contacts it went to, once Outlook
// confirms it went: those its addresses belong to, and the contact its
// conversation is linked to.
func TestMailSentFromOutlookTouchesItsContacts(t *testing.T) {
	t.Parallel()
	r := startOutlookSendTest(t, nil) // a draft to nadia@example.test
	ctx := context.Background()
	maju := r.a.createCompany(r.user, map[string]any{"name": "Maju Teknologi"})
	other := r.a.createCompany(r.user, map[string]any{"name": "Contoh Berhad"})
	nadia := r.a.createContact(r.user, map[string]any{"companyId": maju.Id, "firstName": "Nadia", "email": "Nadia@Example.test"})
	linked := r.a.createContact(r.user, map[string]any{"companyId": other.Id, "firstName": "Lina", "email": "lina.new@contoh.test"})
	bystander := r.a.createContact(r.user, map[string]any{"companyId": other.Id, "firstName": "Wei", "email": "wei@contoh.test"})
	runCoreJobsUntilIdle(t, r.a, r.tenant) // their email checks
	// The conversation was linked to Lina before her address changed.
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO email_outlook_link (mailbox_id, tenant_id, user_id, conversation, contact_id)
		SELECT mailbox_id, tenant_id, user_id, conversation, $2 FROM email_outlook_message WHERE id = $1`, r.draft.MessageId, linked.Id)
	require.NoError(t, err)
	age(t, "contact", nadia.Id, linked.Id, bystander.Id)
	age(t, "company", maju.Id, other.Id)

	queued := r.queue(t, map[string]any{"expectedVersion": 0})
	assert.False(t, touchedLately(t, "contact", nadia.Id), "not before Outlook confirms it went")
	r.due(t, queued.Id)
	runCoreJobsUntilIdle(t, r.a, r.tenant)
	require.Equal(t, api.OutlookScheduledSendStatusSent, r.list(t)[0].Status)
	assert.True(t, touchedLately(t, "contact", nadia.Id), "the contact it went to (any case)")
	assert.True(t, touchedLately(t, "company", maju.Id), "and their company")
	assert.True(t, touchedLately(t, "contact", linked.Id), "the contact the conversation is linked to")
	assert.True(t, touchedLately(t, "company", other.Id))
	assert.False(t, touchedLately(t, "contact", bystander.Id), "not someone else at the company")
}

// A batch of emails and an edit of one of its contacts at the same moment
// both go through: touches lock contacts before companies, in order, as an
// edit does (they deadlocked, a 500, before).
func TestABatchOfEmailsAndAnEditAtOnceBothGoThrough(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	maju := a.createCompany(token, map[string]any{"name": "Maju Teknologi"})
	contoh := a.createCompany(token, map[string]any{"name": "Contoh Berhad"})
	var people []map[string]any
	var ids []string
	for i, who := range []string{"aisyah", "farid", "lee", "wei", "nur", "raj"} {
		company := map[bool]string{true: maju.Id, false: contoh.Id}[i%2 == 0]
		c := a.createContact(token, map[string]any{"companyId": company, "firstName": who, "email": who + "@example.test"})
		people = append(people, map[string]any{"contactId": c.Id})
		ids = append(ids, c.Id)
	}
	for round := range 8 {
		age(t, "contact", ids...)
		age(t, "company", maju.Id, contoh.Id)
		var wg sync.WaitGroup
		statuses := make(chan int, 1+len(ids))
		wg.Add(1)
		go func() {
			defer wg.Done()
			statuses <- a.request(http.MethodPost, "/v1/email-batches", token, map[string]any{
				"recipients": people, "subject": "Round", "bodyHtml": "<p>Hi [First name],</p>",
			}).Status
		}()
		for _, id := range ids[1:] {
			wg.Add(1)
			go func() {
				defer wg.Done()
				var c api.Contact
				a.request(http.MethodGet, "/v1/contacts/"+id, token, nil).JSON(&c)
				statuses <- a.request(http.MethodPatch, "/v1/contacts/"+id, token, map[string]any{"version": c.Version, "title": "HR"}).Status
			}()
		}
		wg.Wait()
		close(statuses)
		for status := range statuses {
			assert.Less(t, status, 500, "round %d", round)
		}
	}
}
