package app_test

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// callAgainDesk is a company whose recruiter has an open job and people
// HyPlug already knows.
type callAgainDesk struct {
	*testApp
	tenant testutil.Tenant
	token  string // the recruiter, who owns the job
	job    api.JobOrder
}

func newCallAgainDesk(t *testing.T, title string, overrides ...map[string]string) callAgainDesk {
	t.Helper()
	d := callAgainDesk{testApp: newTestApp(t, overrides...), tenant: testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)}
	d.token = d.tenant.Users[api.RoleRecruiter].Token
	client := d.createCompany(d.token, map[string]any{"name": "Bluewater Logistics"})
	d.job = d.createJob(d.token, map[string]any{"companyId": client.Id, "title": title, "description": "Own hiring for our depots: sourcing, interviews and offers."})
	return d
}

func (d callAgainDesk) exec(query string, args ...any) {
	d.t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), query, args...)
	require.NoError(d.t, err)
}

// someone is a candidate added three years ago, in this role at this company since then ("": no work history).
func (d callAgainDesk) someone(first, last, title, company, since string) api.Candidate {
	d.t.Helper()
	c := d.createCandidate(d.token, map[string]any{"firstName": first, "lastName": last, "currentTitle": title, "currentCompany": company, "email": strings.ToLower(first) + "@example.com"})
	if since != "" {
		d.jobsOf(d.token, c, map[string]any{"title": title, "company": company, "startDate": since, "endDate": nil, "current": true, "description": nil})
	}
	d.exec(`UPDATE candidate SET created_at = now() - interval '3 years' WHERE id = $1`, c.Id)
	return c
}

// called writes a note about a call with them so long ago.
func (d callAgainDesk) called(c api.Candidate, ago string) {
	d.t.Helper()
	note, res := d.writeNote(d.token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call", "body": "Spoke for five minutes."})
	require.Equal(d.t, http.StatusCreated, res.Status, "%s", res.Body)
	d.exec(`UPDATE note SET created_at = now() - $2::interval WHERE id = $1`, note.Id, ago)
}

// archived makes someone a person of the JobAdder archive brought in that long ago (made: by the import itself).
func (d callAgainDesk) archived(c api.Candidate, ago string, made bool) (personID string) {
	d.t.Helper()
	run := adminText(d.t, `INSERT INTO jobadder_import (tenant_id, snapshot, source) VALUES ($1, 'made up ' || $2, 'test') RETURNING id`, d.tenant.ID, c.Id)
	personID = adminText(d.t, `INSERT INTO jobadder_person (tenant_id, jobadder_id, record, record_sha256, import_id, candidate_id, brought_by, brought_at)
		VALUES ($1, $2, '{}', repeat('0', 64), $3, $2, $4, now() - $5::interval) RETURNING id`, d.tenant.ID, c.Id, run, d.tenant.Users[api.RoleOwner].ID, ago)
	if made {
		d.exec(`UPDATE candidate SET created_at = now() - $2::interval WHERE id = $1`, c.Id, ago)
	}
	return personID
}

// placedFromJobAdder is a JobAdder placement of an archive person at a company.
func (d callAgainDesk) placedFromJobAdder(personID, company, status string) {
	d.t.Helper()
	d.exec(`INSERT INTO placement (tenant_id, imported_from, job_order_id, jobadder_person_id, company_name, job_title, start_date, guarantee_days, status, left_on, created_by)
		VALUES ($1, 'jobadder', $2, $3, $4, 'Recruiter', '2021-05-03', 90, $5, CASE WHEN $5 = 'fell_through' THEN date '2021-06-01' END, $6)`,
		d.tenant.ID, d.job.Id, personID, company, status, d.tenant.Users[api.RoleOwner].ID)
}

// readPeople has the meaning model read everyone not read yet.
func (d callAgainDesk) readPeople() {
	d.t.Helper()
	d.exec(`UPDATE meaning_sweep SET due_at = now() - interval '1 day' WHERE tenant_id = $1`, d.tenant.ID) // now, not in an hour
	d.request(http.MethodGet, "/v1/meaning/status", d.token, nil)
	readByMeaning(d.t, d.testApp, aiConnFor(d.t), d.tenant.ID)
}

// read has it read everyone, and the job.
func (d callAgainDesk) read(understood string) {
	d.t.Helper()
	d.readPeople()
	suggestionsFor(d.t, d.testApp, d.token, d.job.Id)
	_, ok := readSearch(d.t, d.testApp, aiConnFor(d.t), d.tenant.ID, api.MeaningUnderstood{Role: str(understood), Family: str("recruitment")})
	require.True(d.t, ok)
}

// watch is the hourly check.
func (d callAgainDesk) watch() {
	d.t.Helper()
	d.exec(`UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, d.tenant.ID)
	queued, err := d.modules.Matching.ScheduleWatch(context.Background(), d.tenant.ID)
	require.NoError(d.t, err)
	require.True(d.t, queued)
	runCoreJobsUntilIdle(d.t, d.testApp, d.tenant.ID)
}

// rows are their Today rows about people worth a call again.
func (d callAgainDesk) rows(token string) []api.TodayItem {
	d.t.Helper()
	var out []api.TodayItem
	for _, it := range d.today(token, "").Items {
		if it.Kind == api.TodayKindCallAgain {
			out = append(out, it)
		}
	}
	return out
}

// again is who of a job's list is worth a call again, by name.
func again(items []api.MatchSuggestion) map[string]api.CallAgain {
	out := map[string]api.CallAgain{}
	for _, it := range items {
		if a, err := it.Again.Get(); err == nil {
			out[it.CandidateName] = a
		}
	}
	return out
}

// lately is a month too near for "2 years in the same role", in any year.
func lately() string { return time.Now().AddDate(0, -4, 0).Format("2006-01") }

// People HyPlug already knows who fit an open job and may be ready to move
// are marked worth a call again: 2 years in the same role or looking out,
// and nobody in touch for 6 months; those brought in from JobAdder too,
// though the import is of today, but not whoever works for the client, or
// still where the agency placed them. The hourly check tells the job's owner
// of them on Today, each once; whoever is called since is dropped from it.
func TestPeopleAlreadyKnownAreWorthACallAgainForAnOpenJob(t *testing.T) {
	t.Parallel()
	d := newCallAgainDesk(t, "Talent Acquisition Lead")
	aiConn := aiConnFor(t)
	aina := d.someone("Aina", "Yusof", "Senior Recruiter", "Northwind Trading", "2021-03")
	d.called(aina, "14 months")
	d.called(d.someone("Bea", "Lim", "Recruiter", "Northwind Trading", "2021"), "1 month")
	d.someone("Cara", "Tan", "Recruiter", "Bluewater Logistics Sdn Bhd", "2020") // works for the client
	d.someone("Dewi", "Ng", "Recruiter", "Northwind Trading", lately())          // new in the role
	farah := d.someone("Farah", "Aziz", "Headhunter", "Contoh Berhad", lately())
	res := d.request(http.MethodPatch, "/v1/candidates/"+farah.Id, d.token, map[string]any{"version": farah.Version + 1, "availability": "looking"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	gita := d.someone("Gita", "Rao", "Recruiter", "Northwind Trading", "2019")
	d.exec(`INSERT INTO email (tenant_id, candidate_id, to_addresses, subject, body, sent_by, sender_name, reply_to, status, sent_at)
		VALUES ($1, $2, ARRAY['Gita@example.com'], 'A role for you', 'Hello', $3, 'Recruiter', 'r@mail.test', 'sent', now() - interval '20 days')`, d.tenant.ID, gita.Id, d.tenant.Users[api.RoleRecruiter].ID)
	d.someone("Ravi", "Kumar", "Accountant", "Northwind Trading", "2015") // does something else

	// Brought in from JobAdder today, with a CV of 2022.
	mei := d.someone("Mei", "Tan", "Recruiter", "Maju Foods Bhd", "2019-08")
	cv := withCV(t, d.testApp, aiConn, d.token, mei.Id, "Recruiter: sourcing and hiring.")
	d.exec(`UPDATE document SET imported = true, created_at = '2022-05-10' WHERE id = $1`, cv)
	d.placedFromJobAdder(d.archived(mei, "0 minutes", true), "Contoh Logistik", "active") // placed once, and gone from there since
	nadia := d.someone("Nadia", "Omar", "Recruiter", "Contoh Logistik Sdn. Bhd.", "2021")
	d.placedFromJobAdder(d.archived(nadia, "0 minutes", true), "Contoh Logistik", "active") // still where the agency placed her
	siti := d.someone("Siti", "Aisyah", "Recruiter", "Contoh Logistik", "2021")
	d.placedFromJobAdder(d.archived(siti, "0 minutes", true), "Contoh Logistik", "cancelled") // that placement never was

	d.read("talent acquisition lead")
	list := suggestionsFor(t, d.testApp, d.token, d.job.Id)
	marked := again(list.Items)
	require.Len(t, marked, 4, "%v", marked)
	assert.Equal(t, "Northwind Trading", marked["Aina Yusof"].Company.MustGet())
	assert.Equal(t, "2021-03", marked["Aina Yusof"].Since.MustGet())
	assert.False(t, marked["Aina Yusof"].Looking)
	assert.False(t, marked["Aina Yusof"].LastContactAt.IsNull())
	assert.True(t, marked["Aina Yusof"].CvFrom.IsNull())
	assert.True(t, marked["Farah Aziz"].Looking)
	assert.True(t, marked["Farah Aziz"].LastContactAt.IsNull(), "nobody was ever in touch")
	assert.Equal(t, "2019-08", marked["Mei Tan"].Since.MustGet())
	assert.Equal(t, "2022-05-10", marked["Mei Tan"].CvFrom.MustGet().Format("2006-01-02"), "how old what HyPlug knows is")
	assert.Contains(t, marked, "Siti Aisyah")
	assert.Nil(t, list.CallAgain, "nobody further down")

	d.watch()
	assert.Empty(t, d.rows(d.tenant.Users[api.RoleOwner].Token), "only the job's owner is told")
	rows := d.rows(d.token)
	require.Len(t, rows, 1)
	assert.Equal(t, "Worth a call", rows[0].Label)
	assert.Equal(t, "4 people worth a call again", rows[0].Title[0].Text)
	assert.Equal(t, "#/jobs/"+d.job.Id+"?show=call-again", rows[0].Action.Href)
	for _, it := range d.today(d.token, "").Items {
		assert.NotEqual(t, api.TodayKindPossibleMatch, it.Kind, "nobody of them is new")
	}
	key := rows[0].Key
	d.watch()
	assert.Equal(t, key, d.rows(d.token)[0].Key, "told of once")

	d.called(aina, "0 minutes")
	rows = d.rows(d.token)
	assert.Equal(t, "3 people worth a call again", rows[0].Title[0].Text, "called since")
	assert.NotContains(t, rows[0].Why, "Aina")
	require.Equal(t, http.StatusOK, d.markToday(d.token, rows[0].Key, "done").Status)
	assert.Empty(t, d.rows(d.token))
	d.watch()
	assert.Empty(t, d.rows(d.token), "Done holds")

	// Who may not read the notes or emails cannot know who was called: they are told of nobody.
	d.setRole(d.tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0,
		"permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsRead), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Empty(t, again(suggestionsFor(t, d.testApp, d.token, d.job.Id).Items))
}

// More people than the list shows are looked at for who is worth a call
// again: they come beside the list, which stays as it was.
func TestPeopleWorthACallAgainAreFoundBeyondTheListShown(t *testing.T) {
	t.Parallel()
	d := newCallAgainDesk(t, "Recruitment Manager")
	for range 21 { // better matches, all spoken to lately
		c := d.createCandidate(d.token, map[string]any{"firstName": "Example", "currentTitle": "Recruitment Manager"})
		require.NotEmpty(t, c.Id) // added today: somebody dealt with them
	}
	hana := d.someone("Hana", "Lee", "Recruitment Lead", "Northwind Trading", "2020")
	d.someone("Ivan", "Low", "Recruitment Lead", "Northwind Trading", lately())
	d.read("recruitment manager")

	list := suggestionsFor(t, d.testApp, d.token, d.job.Id)
	require.Len(t, list.Items, 20)
	assert.Empty(t, again(list.Items))
	require.NotNil(t, list.CallAgain)
	require.Len(t, *list.CallAgain, 1)
	further := (*list.CallAgain)[0]
	assert.Equal(t, hana.Id, further.CandidateId)
	assert.Equal(t, "2020", further.Again.MustGet().Since.MustGet())
	assert.Contains(t, []api.MeaningWhyStrength{api.MeaningWhyStrengthStrong, api.MeaningWhyStrengthGood}, further.Why.MustGet().Strength)

	d.watch()
	rows := d.rows(d.token)
	require.Len(t, rows, 1)
	assert.Equal(t, "Hana Lee", rows[0].Why)
	after := suggestionsFor(t, d.testApp, d.token, d.job.Id)
	require.NotNil(t, after.CallAgain, "whom Today names is on the job's page")
	assert.Equal(t, hana.Id, (*after.CallAgain)[0].CandidateId)

	// On the job, or not for it: told of no more, there or on Today.
	d.addToJob(d.token, d.job.Id, hana.Id)
	assert.Nil(t, suggestionsFor(t, d.testApp, d.token, d.job.Id).CallAgain)
	assert.Empty(t, d.rows(d.token))
}

// Whoever the owner was told of as a new possible candidate takes nobody's
// place among those worth a call again: while a big JobAdder import runs,
// better matches push the first ones off the list, and all of those were
// told of already.
func TestPeopleToldOfAsNewLeaveRoomForThoseWorthACallAgain(t *testing.T) {
	t.Parallel()
	d := newCallAgainDesk(t, "Recruitment Manager")
	d.createCandidate(d.token, map[string]any{"firstName": "Example", "currentTitle": "Accountant"})
	d.read("recruitment manager")
	d.watch() // the job's first check
	for i := range 11 {
		d.archived(d.someone("Lead"+strconv.Itoa(i), "Example", "Recruitment Lead", "Northwind Trading", "2020"), "0 minutes", true)
	}
	d.readPeople()
	d.watch()
	matches := func() []string {
		var out []string
		for _, it := range d.today(d.token, "").Items {
			if it.Kind == api.TodayKindPossibleMatch {
				out = append(out, it.Title[0].Text)
			}
		}
		return out
	}
	assert.Equal(t, []string{"11 possible candidates"}, matches(), "brought in after the job's first check")
	assert.Empty(t, d.rows(d.token), "told of already")

	for range 21 { // better ones come in, and one who was there all along is worth a call by now
		d.createCandidate(d.token, map[string]any{"firstName": "Better", "currentTitle": "Recruitment Manager"})
	}
	d.someone("Hana", "Lee", "Recruitment Lead", "Contoh Berhad", "2020")
	d.readPeople()
	d.watch()
	rows := d.rows(d.token)
	require.Len(t, rows, 1)
	assert.Equal(t, "Hana Lee", rows[0].Why)
	require.NotNil(t, suggestionsFor(t, d.testApp, d.token, d.job.Id).CallAgain)
	assert.Len(t, *suggestionsFor(t, d.testApp, d.token, d.job.Id).CallAgain, 10, "the job's page shows them with the others")
}

// Bola reads who is worth a call again for the job asked about: since when
// they are in their role and when anybody was last in touch, never where
// they work or who they are.
func TestBolaKnowsWhoIsWorthACallAgain(t *testing.T) {
	t.Parallel()
	d := newCallAgainDesk(t, "Talent Acquisition Lead", map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	d.someone("Aina", "Yusof", "Senior Recruiter", "Northwind Trading", "2021-03")
	d.read("talent acquisition lead")
	res := d.ask(d.token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Who can I call again for the Talent Acquisition Lead job?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var answer api.AssistantAnswer
	res.JSON(&answer)
	asked := aiAnswers(t, d.testApp, aiConnFor(t), answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	var seen strings.Builder
	for _, s := range asked.Sections {
		seen.WriteString(s.Title + "\n" + s.Text + "\n")
	}
	assert.Regexp(t, `- Candidate \d+: Senior Recruiter; [^\n]*worth a call again \(in the same role since 2021-03, no contact recorded\)`, seen.String())
	assert.NotContains(t, seen.String(), "Aina")
	assert.NotContains(t, seen.String(), "Northwind", "nor where they work")
}
