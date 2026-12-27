package app_test

// What the lists say beside each row (1.286.0): when someone was last in
// touch, and a company's open jobs, placements, job ads and fee.

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

type listFacts struct {
	*testApp
	tenant testutil.Tenant
	token  string
}

func (d listFacts) exec(query string, args ...any) {
	d.t.Helper()
	_, err := testutil.Current.Admin.Exec(d.t.Context(), query, args...)
	require.NoError(d.t, err)
}

// noted writes a note of a kind on a record, that long ago.
func (d listFacts) noted(subject, id, kind, ago string) {
	d.t.Helper()
	d.exec(`INSERT INTO note (tenant_id, subject_type, subject_id, kind, body, author_id, author_name, created_at) VALUES ($1, $2, $3, $4, 'Spoke', $5, 'Bea Lim', now() - $6::interval)`,
		d.tenant.ID, subject, id, kind, d.tenant.Users[api.RoleRecruiter].ID, ago)
}

// emailed is an email to someone (column: whose), that long ago.
func (d listFacts) emailed(column, id, to, status, bounced, ago string) {
	d.t.Helper()
	d.exec(`INSERT INTO email (tenant_id, `+column+`, to_addresses, subject, body, sent_by, sender_name, reply_to, status, sent_at, bounced_to)
		VALUES ($1, $2, ARRAY[$3], 'Hello', 'Hello', $4, 'Bea Lim', 'bea@mail.test', $5, now() - $6::interval, array_remove(ARRAY[$7], ''))`,
		d.tenant.ID, id, to, d.tenant.Users[api.RoleRecruiter].ID, status, ago, bounced)
}

// last is when each record was last in touch: how, and how many days ago.
func (d listFacts) last(token, subject string, ids ...string) map[string]string {
	d.t.Helper()
	res := d.request(http.MethodPost, "/v1/notes/last-contacts", token, map[string]any{"subjectType": subject, "ids": ids})
	require.Equal(d.t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.LastContacts
	res.JSON(&got)
	out := map[string]string{}
	for _, it := range got.Items {
		assert.NotContains(d.t, out, it.Id, "answered once")
		out[it.Id] = string(it.How) + " " + time.Since(it.At).Round(24*time.Hour).String()
	}
	return out
}

func days(n int) string { return (time.Duration(n) * 24 * time.Hour).String() }

func newListFacts(t *testing.T) listFacts {
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleHiringManager)
	return listFacts{newTestApp(t), tenant, tenant.Users[api.RoleRecruiter].Token}
}

// The newest note of being in touch or email sent, whichever came last; a
// company counts its contacts'. A reference check is with someone else, and
// an email that came back or was not sent reached nobody.
func TestTheListsSayWhenEachWasLastInTouch(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	dana := d.createCandidate(d.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.com"})
	arif := d.createCandidate(d.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "email": "arif@example.com"})
	mei := d.createCandidate(d.token, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei@example.com"})
	d.noted("candidate", dana.Id, "screening", "9 days")
	d.noted("candidate", dana.Id, "whatsapp", "4 days")
	d.noted("candidate", dana.Id, "reference", "1 day")
	d.noted("candidate", arif.Id, "call", "30 days")
	d.emailed("candidate_id", arif.Id, "Arif@example.com", "sent", "", "3 days")
	d.emailed("candidate_id", mei.Id, "mei@example.com", "sent", "mei@example.com", "3 days")
	assert.Equal(t, map[string]string{dana.Id: "whatsapp " + days(4), arif.Id: "email " + days(3)},
		d.last(d.token, "candidate", dana.Id, arif.Id, mei.Id, dana.Id), "nobody reached Mei")

	maju := d.createCompany(d.token, map[string]any{"name": "Maju Foods Bhd"})
	quiet := d.createCompany(d.token, map[string]any{"name": "Contoh Berhad"})
	hana := d.createContact(d.token, map[string]any{"firstName": "Hana", "lastName": "Aziz", "companyId": maju.Id, "email": "hana@example.com"})
	joanne := d.createContact(d.token, map[string]any{"firstName": "Joanne", "lastName": "Goh", "companyId": maju.Id})
	d.noted("company", maju.Id, "general", "40 days")
	d.noted("contact", hana.Id, "bd_call", "20 days")
	d.emailed("contact_id", hana.Id, "hana@example.com", "failed", "", "1 day")
	assert.Equal(t, map[string]string{hana.Id: "bd_call " + days(20)}, d.last(d.token, "contact", hana.Id, joanne.Id))
	assert.Equal(t, map[string]string{maju.Id: "bd_call " + days(20)}, d.last(d.token, "company", maju.Id, quiet.Id), "the call with its contact")
	d.emailed("contact_id", hana.Id, "hana@example.com", "sent", "", "6 days")
	assert.Equal(t, map[string]string{maju.Id: "email " + days(6)}, d.last(d.token, "company", maju.Id))

	// Another agency's are nobody's here.
	stranger := newListFacts(t)
	assert.Empty(t, stranger.last(stranger.token, "candidate", dana.Id))
	assert.Empty(t, stranger.last(stranger.token, "company", maju.Id))
}

// Who may not read emails is told of the notes alone, who may not see a
// sensitive note of the one before it, and who sees only some candidates of
// those.
func TestLastInTouchKeepsToWhatEachMayRead(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	dana := d.createCandidate(d.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.com"})
	d.noted("candidate", dana.Id, "call", "9 days")
	d.emailed("candidate_id", dana.Id, "dana.lim@example.com", "sent", "", "3 days")
	owner := d.tenant.Users[api.RoleOwner].Token
	d.setRole(owner, "recruiter", map[string]any{"version": 0,
		"permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsRead), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Equal(t, map[string]string{dana.Id: "call " + days(9)}, d.last(d.token, "candidate", dana.Id))
	assert.Equal(t, map[string]string{dana.Id: "email " + days(3)}, d.last(owner, "candidate", dana.Id))

	d.setRole(owner, "recruiter", map[string]any{"version": 1,
		"permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesSensitiveRead), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	d.exec(`UPDATE candidate SET owner_id = $2 WHERE id = $1`, dana.Id, d.tenant.Users[api.RoleOwner].ID)
	assert.Empty(t, d.last(d.token, "candidate", dana.Id), "not theirs to see")
	assert.Equal(t, http.StatusBadRequest, d.request(http.MethodPost, "/v1/notes/last-contacts", d.token, map[string]any{"subjectType": "job", "ids": []string{"x"}}).Status)
}

func (d listFacts) facts(token string, ids ...string) map[string]api.CompanyFacts {
	d.t.Helper()
	res := d.request(http.MethodPost, "/v1/companies/facts", token, map[string]any{"ids": ids})
	require.Equal(d.t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CompanyFactsList
	res.JSON(&got)
	out := map[string]api.CompanyFacts{}
	for _, it := range got.Items {
		out[it.Id] = it
	}
	return out
}

// Beside a company: its open jobs with the last changed named, the
// placements that stand (one that fell through does not, one brought from
// JobAdder does), the jobs it advertises (one on two sites counts once, one
// closed or set aside not) and the fees of its terms.
func TestTheCompaniesListSaysWhatIsGoingOnWithEach(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	maju := d.createCompany(d.token, map[string]any{"name": "Maju Foods Sdn Bhd"})
	quiet := d.createCompany(d.token, map[string]any{"name": "Contoh Berhad"})
	job := func(title string) string {
		return d.createJob(d.token, map[string]any{"companyId": maju.Id, "title": title}).Id
	}
	place := func(jobID, name string) string {
		app := d.addToJob(d.token, jobID, d.createCandidate(d.token, map[string]any{"firstName": name}).Id)
		return d.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", d.token, map[string]any{"startDate": "2026-02-02"}, http.StatusCreated).Id
	}
	closed := job("Buyer")
	place(closed, "Arif")
	gone := place(closed, "Mei")
	d.exec(`UPDATE placement SET status = 'cancelled' WHERE id = $1`, gone)
	person := callAgainDesk{d.testApp, d.tenant, d.token, api.JobOrder{Id: closed}}
	person.placedFromJobAdder(person.archived(d.createCandidate(d.token, map[string]any{"firstName": "Siti"}), "1 day", true), "Maju Foods", "active")
	d.exec(`UPDATE job_order SET status = 'filled' WHERE id = $1`, closed)
	job("Clerk")
	job("Driver")
	job("Picker")
	lead := func(company, companyID, title, status string, closedNow bool) {
		d.exec(`INSERT INTO job_lead (tenant_id, company_name, company_id, title, status, closed_at, created_by)
			VALUES ($1, $2, nullif($3, ''), $4, $5, CASE WHEN $6 THEN now() END, 'test')`, d.tenant.ID, company, companyID, title, status, closedNow)
	}
	lead("Maju Foods", "", "Cook", "new", false)
	lead("Maju Foods Sdn. Bhd.", maju.Id, "Cook", "new", false) // the same job on another site
	lead("Their recruiter's name", maju.Id, "Baker", "contacted", false)
	lead("Maju Foods", "", "Waiter", "ignored", false)
	lead("Maju Foods", "", "Cleaner", "new", true)
	lead("Bluewater Logistics", "", "Driver", "new", false)
	res := d.request(http.MethodPut, "/v1/companies/"+maju.Id+"/terms", d.token, map[string]any{"version": 0, "salaryCurrency": "MYR", "signedOn": nil, "notes": nil,
		"tiers": []map[string]any{
			{"salaryFrom": nil, "salaryBelow": "120000", "feePercent": "9.50", "paymentTermsDays": 30, "guaranteeDays": 90, "remarks": nil},
			{"salaryFrom": "120000", "salaryBelow": nil, "feePercent": "22", "paymentTermsDays": 30, "guaranteeDays": 90, "remarks": nil},
		}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	got := d.facts(d.token, maju.Id, quiet.Id)
	require.Len(t, got, 2)
	open := got[maju.Id].OpenJobs.MustGet()
	assert.Equal(t, 3, open.Count)
	assert.Equal(t, []string{"Picker", "Driver"}, open.Titles)
	assert.Equal(t, 2, got[maju.Id].Placed.MustGet())
	assert.Equal(t, 2, got[maju.Id].JobAds.MustGet())
	assert.Equal(t, "9.5", got[maju.Id].Fee.MustGet().Lowest)
	assert.Equal(t, "22", got[maju.Id].Fee.MustGet().Highest)
	none := got[quiet.Id]
	assert.Equal(t, 0, none.OpenJobs.MustGet().Count)
	assert.Equal(t, 0, none.Placed.MustGet())
	assert.Equal(t, 0, none.JobAds.MustGet())
	assert.True(t, none.Fee.IsNull())

	// What someone may not read is not said, rather than said to be none.
	d.setRole(d.tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": []api.Permission{api.PermissionCompaniesRead},
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	bare := d.facts(d.token, maju.Id)[maju.Id]
	assert.True(t, bare.OpenJobs.IsNull())
	assert.True(t, bare.Placed.IsNull())
	assert.True(t, bare.JobAds.IsNull())

	stranger := newListFacts(t)
	assert.Empty(t, stranger.facts(stranger.token, maju.Id))
}
