package app_test

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// pitchDesk is an agency whose recruiter looks after a client, with people
// HyPlug has and companies that are hiring.
type pitchDesk struct {
	*testApp
	tenant     testutil.Tenant
	owner, rec testutil.User
}

func newPitchDesk(t *testing.T, settings ...map[string]string) pitchDesk {
	t.Helper()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	d := pitchDesk{testApp: newTestApp(t, settings...), tenant: tenant, owner: tenant.Users[api.RoleOwner], rec: tenant.Users[api.RoleRecruiter]}
	d.addListWords(d.owner.Token, api.FieldListNameItSkill, "Sourcing", "Interviews", "Excel")
	return d
}

const talentAd = "Own hiring for our depots: sourcing, interviews and offers."

func (d pitchDesk) person(token, first, last, title, company string) api.Candidate {
	d.t.Helper()
	return d.createCandidate(token, map[string]any{"firstName": first, "lastName": last, "currentTitle": title, "currentCompany": company,
		"location": "Petaling Jaya", "skills": []string{"Sourcing", "Interviews", "Excel"}, "email": strings.ToLower(first+"."+last) + "@example.com"})
}

// lead is an ad the owner saved.
func (d pitchDesk) lead(company, title string) api.JobLead {
	d.t.Helper()
	return d.saveLead(d.owner.Token, map[string]any{"companyName": company, "title": title, "location": "Shah Alam", "adText": talentAd})
}

// find has the hourly upkeep's step find the candidates of the fresh leads
// (leads: how many it finds them for), with meaning reading each new ad.
func (d pitchDesk) find(leads int) {
	d.t.Helper()
	ctx := context.Background()
	d.request(http.MethodGet, "/v1/meaning/status", d.owner.Token, nil)
	readByMeaning(d.t, d.testApp, aiConnFor(d.t), d.tenant.ID)
	n, err := d.modules.Leads.FindForFresh(ctx, d.tenant.ID)
	require.NoError(d.t, err)
	require.Equal(d.t, leads, n, "leads whose candidates are looked for")
	runCoreJobsUntilIdle(d.t, d.testApp, d.tenant.ID)
	d.readAds()
	d.exec(`UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'lead_people.find' AND status = 'pending'`, d.tenant.ID)
	runCoreJobsUntilIdle(d.t, d.testApp, d.tenant.ID)
}

// readAds has meaning read the ads waiting to be (each different one once),
// all as ones for a recruiter, and returns how many.
func (d pitchDesk) readAds() int {
	d.t.Helper()
	conn := aiConnFor(d.t)
	for n := 0; ; n++ {
		if _, read := readSearch(d.t, d.testApp, conn, d.tenant.ID, api.MeaningUnderstood{Role: str("talent acquisition lead"), Family: str("recruitment")}); !read {
			return n
		}
	}
}

func (d pitchDesk) exec(query string, args ...any) {
	d.t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), query, args...)
	require.NoError(d.t, err)
}

// pitches are someone's Today rows about a candidate worth pitching.
func (d pitchDesk) pitches(token string) []api.TodayItem {
	d.t.Helper()
	out := []api.TodayItem{}
	for _, it := range d.today(token, "").Items {
		if it.Kind == api.TodayKindLeadPitch {
			out = append(out, it)
		}
	}
	return out
}

func words(title []api.TodayText) string {
	var out strings.Builder
	for _, t := range title {
		out.WriteString(t.Text)
	}
	return out.String()
}

func (d pitchDesk) draft(token, leadID, candidateID string) *response {
	d.t.Helper()
	return d.request(http.MethodGet, "/v1/job-leads/"+leadID+"/pitch-draft?candidateId="+url.QueryEscape(candidateID), token, nil)
}

func (d pitchDesk) pitched(token, leadID, candidateID string) *response {
	d.t.Helper()
	return d.request(http.MethodPost, "/v1/job-leads/"+leadID+"/pitches", token, map[string]any{"candidateId": candidateID})
}

// states is whether each of a lead's candidates can be pitched to its company, by first name.
func (d pitchDesk) states(token, leadID string) map[string]api.LeadPitchState {
	d.t.Helper()
	out := map[string]api.LeadPitchState{}
	for _, p := range d.leadPeople(token, leadID)[leadID].People {
		first, _, _ := strings.Cut(p.Name, " ")
		if p.Pitch != nil {
			out[first] = p.Pitch.State
		}
	}
	return out
}

// off is why a pitch was refused.
func off(t *testing.T, res *response) map[string]any {
	t.Helper()
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	var body api.Error
	res.JSON(&body)
	assert.Equal(t, api.ErrorCodeJOBLEADPITCHOFF, body.Error.Code)
	require.NotNil(t, body.Error.Details)
	return *body.Error.Details
}

// A client is hiring (its ad names it without "Sdn Bhd") and a candidate fits
// the ad: whoever looks after the client is told on Today, once, without
// anyone opening Leads, and not of who works there, was on one of its jobs,
// is placed or is not looking. They write the email from a draft without the
// candidate's name; the pitch is kept, the lead is followed up, and nobody
// is pitched to that client twice.
func TestWhoeverLooksAfterAClientIsToldWhoToPitchToIt(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t)
	rec, owner := d.rec.Token, d.owner.Token
	client := d.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd", "category": "signed_client"})
	aina := d.person(owner, "Aina", "Yusof", "Senior Recruiter", "Contoh Berhad")
	bea := d.person(owner, "Bea", "Lim", "Recruiter", "Northwind Trading")
	cara := d.person(owner, "Cara", "Tan", "Recruiter", "Maju Foods Bhd")
	d.addToJob(rec, d.createJob(rec, map[string]any{"companyId": client.Id, "title": "Payroll Officer"}).Id, cara.Id)
	mei := d.person(owner, "Mei", "Tan", "Recruiter", "Maju Foods Bhd")
	d.exec(`UPDATE candidate SET availability = 'placed' WHERE id = $1`, mei.Id)
	farah := d.person(owner, "Farah", "Aziz", "Recruiter", "Maju Foods Bhd")
	d.exec(`UPDATE candidate SET availability = 'not_looking' WHERE id = $1`, farah.Id)
	d.person(owner, "Ravi", "Kumar", "Accountant", "Maju Foods Bhd") // does something else
	lead := d.lead("Northwind Trading", "Talent Acquisition Lead")
	d.exec(`UPDATE job_lead SET posted_at = now() - interval '2 days' WHERE id = $1`, lead.Id)

	d.find(1)
	assert.Empty(t, d.pitches(owner), "one person is told: whoever looks after the client")
	rows := d.pitches(rec)
	require.Len(t, rows, 1)
	row := rows[0]
	assert.Equal(t, "Worth a pitch", row.Label)
	assert.Equal(t, "Pitch Aina Yusof to Northwind Trading", words(row.Title))
	assert.Equal(t, "For Talent Acquisition Lead · your client · posted 2 days ago", row.Why)
	assert.Equal(t, "#/leads?lead="+lead.Id+"&pitch="+aina.Id, row.Action.Href)
	assert.Equal(t, client.Id, *row.Refs.CompanyId)
	n, err := d.modules.Leads.FindForFresh(context.Background(), d.tenant.ID)
	require.NoError(t, err)
	assert.Zero(t, n, "found already today")

	// On the lead, each of them says whether they can be pitched, or why not.
	assert.Equal(t, map[string]api.LeadPitchState{"Aina": api.LeadPitchStateOk, "Bea": api.LeadPitchStateWorksThere, "Cara": api.LeadPitchStateOnTheirJob,
		"Mei": api.LeadPitchStatePlaced, "Farah": api.LeadPitchStateNotLooking}, d.states(rec, lead.Id))
	for id, reason := range map[string]string{bea.Id: "works_there", cara.Id: "on_their_job", mei.Id: "placed", farah.Id: "not_looking"} {
		assert.Equal(t, reason, off(t, d.draft(rec, lead.Id, id))["reason"])
	}

	res := d.draft(rec, lead.Id, aina.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var draft api.LeadPitchDraft
	res.JSON(&draft)
	assert.Equal(t, client.Id, *draft.CompanyId, "whose contacts it can go to")
	assert.Equal(t, "Aina Yusof", draft.CandidateName, "for whoever sends it")
	assert.Equal(t, "Talent Acquisition Lead: a candidate who could suit you", draft.Subject)
	assert.Contains(t, draft.Body, "Northwind Trading is hiring for its Talent Acquisition Lead role (Shah Alam)")
	assert.Contains(t, draft.Body, "Current role: Senior Recruiter")
	assert.Contains(t, draft.Body, "Strong in: Sourcing, Interviews\n", "what the ad asks for")
	for _, never := range []string{"Aina", "Yusof", "Contoh", "example.com"} {
		assert.NotContains(t, draft.Body+draft.Subject, never)
	}

	// Pitched: kept on the lead, which is followed up in four days; the row is done, and in the Archive.
	res = d.pitched(rec, lead.Id, aina.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var saved api.JobLead
	res.JSON(&saved)
	assert.Equal(t, api.LeadStatusContacted, saved.Status)
	assert.Equal(t, klDay(t, -4), saved.FollowUpOn.MustGet().String())
	assert.Equal(t, client.Id, saved.CompanyId.MustGet(), "its follow-up can go to a contact of theirs")
	assert.Empty(t, d.pitches(rec))
	done := d.todayArchive(rec, "")
	require.Len(t, done.Items, 1)
	assert.Equal(t, "Aina Yusof pitched for Talent Acquisition Lead · Northwind Trading", words(done.Items[0].Title))
	assert.Equal(t, api.TodayHowSent, done.Items[0].How)
	assert.False(t, done.Items[0].CanPutBack)
	first := d.leadPeople(rec, lead.Id)[lead.Id].People[0]
	assert.Equal(t, aina.Id, first.CandidateId)
	assert.Equal(t, api.LeadPitchStatePitched, first.Pitch.State)
	require.NotNil(t, first.Pitch.At)
	require.NotNil(t, first.Pitch.ByName)
	audited := d.auditLog(owner, "?action=job_lead.pitched")
	require.Len(t, audited.Items, 1)
	assert.Equal(t, lead.Id, audited.Items[0].EntityId)

	// Another ad of the client's soon after: Aina is not told of again; it says she was pitched for the other.
	second := d.lead("Northwind Trading Sdn. Bhd.", "Recruiter")
	d.find(1)
	assert.Empty(t, d.pitches(rec))
	for _, p := range d.leadPeople(rec, second.Id)[second.Id].People {
		if p.CandidateId == aina.Id {
			assert.Equal(t, api.LeadPitchStatePitched, p.Pitch.State)
			assert.Equal(t, "Talent Acquisition Lead", *p.Pitch.ForTitle)
		}
	}
}

// Two ads of one company come one at a time, the newest first: the other
// once that one is done, or has nobody left to pitch.
func TestACompanysAdsToPitchForComeOneAtATime(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t)
	rec, owner := d.rec.Token, d.owner.Token
	d.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd", "category": "signed_client"})
	looking := func(who api.Candidate, availability string) {
		d.exec(`UPDATE candidate SET availability = $2 WHERE id = $1`, who.Id, availability)
	}
	shown := func() string {
		rows := d.pitches(rec)
		require.Len(t, rows, 1, "one of them at a time")
		return words(rows[0].Title) + ": " + rows[0].Why
	}
	bea := d.person(owner, "Bea", "Lim", "Recruiter", "Maju Foods Bhd")
	aina := d.person(owner, "Aina", "Yusof", "Senior Recruiter", "Contoh Berhad")
	looking(aina, "not_looking")
	d.lead("Northwind Trading", "Recruiter")
	d.find(1)
	assert.Equal(t, "Pitch Bea Lim to Northwind Trading: For Recruiter · your client", shown())

	looking(aina, "looking")
	looking(bea, "not_looking")
	newest := d.lead("Northwind Trading Sdn. Bhd.", "Talent Acquisition Lead")
	d.find(1)
	looking(bea, "looking") // now one could be pitched for each
	const first, other = "Pitch Aina Yusof to Northwind Trading Sdn. Bhd.: For Talent Acquisition Lead · your client", "Pitch Bea Lim to Northwind Trading: For Recruiter · your client"
	assert.Equal(t, first, shown())
	key := "lead_pitch:" + newest.Id
	require.Equal(t, http.StatusOK, d.markToday(rec, key, "done").Status)
	assert.Equal(t, other, shown(), "with the first done, the other")
	d.request(http.MethodDelete, "/v1/today/marks?key="+key, rec, nil)
	assert.Equal(t, first, shown(), "put back")
	looking(aina, "placed")
	assert.Equal(t, other, shown(), "nobody left to pitch for the newest")
}

// Nobody is told of a pitch to a company that has that very job open in
// HyPlug (its candidates are put on it), nor to another agency advertising a
// client's job; of a job on two sites, someone is told once.
func TestNobodyIsToldToPitchWhereThereIsAJobOrAnotherAgency(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t)
	rec, owner := d.rec.Token, d.owner.Token
	client := d.createCompany(rec, map[string]any{"name": "Bluewater Logistics Sdn Bhd"})
	job := d.createJob(rec, map[string]any{"companyId": client.Id, "title": "Talent Acquisition Lead (Contract)"})
	aina := d.person(rec, "Aina", "Yusof", "Senior Recruiter", "Contoh Berhad")
	open := d.lead("Bluewater Logistics", "Talent Acquisition Lead")
	agency := d.lead("Agensi Pekerjaan Bintang Sdn Bhd", "Talent Acquisition Lead")
	d.saveLead(owner, map[string]any{"companyName": "Maju Foods Bhd", "title": "Recruiter", "adText": talentAd, "url": "https://www.linkedin.com/jobs/view/4012340001/"})
	d.saveLead(owner, map[string]any{"companyName": "Maju Foods", "title": "Recruiter", "adText": talentAd, "url": "https://my.jobstreet.com/job/80010001"})

	d.find(3) // the job on two sites counts once
	rows := d.pitches(rec)
	require.Len(t, rows, 1, "%v", rows)
	assert.Equal(t, "Pitch Aina Yusof to Maju Foods Bhd", words(rows[0].Title), "told as her own recruiter: the company is new")
	assert.Equal(t, "For Recruiter", rows[0].Why)
	assert.Empty(t, d.pitches(owner))

	listed := d.leadPeople(rec, open.Id)[open.Id]
	require.NotNil(t, listed.OpenJob)
	assert.Equal(t, job.Id, listed.OpenJob.Id)
	why := off(t, d.draft(rec, open.Id, aina.Id))
	assert.Equal(t, "has_job", why["reason"])
	assert.Equal(t, job.Id, why["jobId"])
	assert.Equal(t, http.StatusOK, d.draft(rec, agency.Id, aina.Id).Status, "whoever wants to may still write to them")

	// Not a pitch for today: put off, or done with; the other ads stay as they are.
	require.Equal(t, http.StatusOK, d.markToday(rec, rows[0].Key, "later", "tomorrow").Status)
	assert.Empty(t, d.pitches(rec))
	d.request(http.MethodDelete, "/v1/today/marks?key="+rows[0].Key, rec, nil)
	require.Equal(t, http.StatusOK, d.markToday(rec, rows[0].Key, "done").Status)
	assert.Empty(t, d.pitches(rec))
	assert.Equal(t, "Aina Yusof could fit Recruiter · Maju Foods Bhd", words(d.todayArchive(rec, "").Items[0].Title))
}

// Each person is told only of candidates they may see, and nobody of one who
// withdrew consent; a merged duplicate keeps whom they were pitched to.
func TestAPitchIsOnlyOfWhoCanBeSeenAndMayBeContacted(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t)
	rec, owner := d.rec.Token, d.owner.Token
	d.setRole(owner, "recruiter", map[string]any{"version": 0, "candidateScope": "own", "jobCandidates": false,
		"permissions": authz.PermissionsForRole(api.RoleRecruiter)}, http.StatusOK)
	d.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"}) // the recruiter's client
	aina := d.person(owner, "Aina", "Yusof", "Senior Recruiter", "Contoh Berhad")
	lead := d.lead("Northwind Trading", "Talent Acquisition Lead")
	d.find(1)
	assert.Empty(t, d.pitches(rec), "Aina is the owner's, and this recruiter sees only their own")
	require.Len(t, d.pitches(owner), 1, "so her own recruiter is told")
	assert.Equal(t, http.StatusNotFound, d.draft(rec, lead.Id, aina.Id).Status)
	assert.Equal(t, http.StatusNotFound, d.pitched(rec, lead.Id, aina.Id).Status)

	d.setConsent(owner, aina.Id, map[string]any{"expectedVersion": 0, "status": "withdrawn", "method": "email", "day": klDay(t, 0)}, http.StatusOK)
	assert.Empty(t, d.pitches(owner), "never once consent is withdrawn")
	assert.Equal(t, http.StatusNotFound, d.draft(owner, lead.Id, aina.Id).Status)
	d.setConsent(owner, aina.Id, map[string]any{"expectedVersion": 1, "status": "given", "method": "email", "day": klDay(t, 0)}, http.StatusOK)
	require.Len(t, d.pitches(owner), 1)

	require.Equal(t, http.StatusOK, d.pitched(owner, lead.Id, aina.Id).Status)
	twin := d.person(owner, "Aina", "Yusoff", "Recruiter", "Contoh Berhad")
	require.Equal(t, http.StatusOK, d.mergeInto(owner, twin, aina.Id).Status)
	people := d.leadPeople(owner, lead.Id)[lead.Id].People
	require.NotEmpty(t, people)
	assert.Equal(t, twin.Id, people[0].CandidateId, "the one kept was pitched")
	assert.Equal(t, api.LeadPitchStatePitched, people[0].Pitch.State)
}

// The worker's hourly round finds the candidates of fresh leads by itself.
// Not parallel: the round acts on every company.
func TestTheHourlyRoundLooksForWhoToPitch(t *testing.T) {
	d := newPitchDesk(t)
	d.lead("Northwind Trading", "Talent Acquisition Lead")
	old := d.lead("Maju Foods Bhd", "Talent Acquisition Lead")
	d.exec(`UPDATE job_lead SET first_seen_at = now() - interval '8 days' WHERE id = $1`, old.Id)
	written := d.lead("Contoh Berhad", "Talent Acquisition Lead")
	d.exec(`UPDATE job_lead SET status = 'contacted' WHERE id = $1`, written.Id)
	app.UpkeepOnce(context.Background(), d.deps, d.modules)
	assert.Equal(t, 1, peopleJobs(t, d.tenant.ID))
	var asked int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT jsonb_array_length(payload->'leadIds') FROM job WHERE tenant_id = $1 AND kind = 'lead_people.find'`,
		d.tenant.ID).Scan(&asked))
	assert.Equal(t, 1, asked, "the fresh one: not the one of last week, nor the one written to")
	app.UpkeepOnce(context.Background(), d.deps, d.modules)
	assert.Equal(t, 1, peopleJobs(t, d.tenant.ID), "not twice while it waits")
}
