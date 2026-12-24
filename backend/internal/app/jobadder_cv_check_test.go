package app_test

// The archive's CV check (1.206.0): each archive person's newest résumé read
// in the background with HyPlug's CV reader (nobody becomes a candidate),
// what it says sorted against JobAdder's fields (fixes used, conflicts left
// for a person), the review (accept, skip, undo, a group at once), and Bring
// into HyPlug using what was accepted while JobAdder's name stays findable.
// Made-up people and résumés only.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const (
	nurulCV = "Nurul Huda binti Azman\nnurul.huda@example.test | +60 12-555 0131\nEXPERIENCE\n" +
		"Senior Accountant | Contoh Logistik Sdn Bhd | Mar 2021 - Present\n"
	tanCV   = "Lim Kok Seng\nlim.ks@example.test\nExpected salary: RM 9,876\n"
	priyaCV = "Priya a/p Subramaniam\npriya.s@example.test\n"
)

// archiveWithResumes is a made-up archive: "Resume" (JobAdder's junk name
// for Nurul, a text résumé), Tan (a résumé naming someone else, and pay),
// Priya (a PDF résumé with her full name) and Hafiz (a cover letter only).
func archiveWithResumes() *jobaddertest.Export {
	e := jobaddertest.New()
	e.Candidate("31", `{"candidateId":31,"firstName":"Resume","lastName":"","email":"nurul.huda@example.test","updatedAt":"2019-01-01T00:00:00Z"}`)
	e.Candidate("32", `{"candidateId":32,"firstName":"Tan","lastName":"Wei Ming","email":"tan.weiming@example.test",`+
		`"employment":{"current":{"position":"Analyst","employer":"Syarikat Lama","salary":{"ratePer":"Year","rateHigh":123457,"currency":"MYR"}}},`+
		`"updatedAt":"2023-01-01T00:00:00Z"}`)
	e.Candidate("33", `{"candidateId":33,"firstName":"Priya","email":"priya.s@example.test","updatedAt":"2020-01-01T00:00:00Z"}`)
	e.Candidate("34", `{"candidateId":34,"firstName":"Hafiz","lastName":"Rahim","updatedAt":"2020-01-01T00:00:00Z"}`)
	e.CandidateFile("31", "131", "Resume.txt", "text/plain", []byte(nurulCV),
		`{"attachmentId":131,"fileName":"Resume.txt","type":"Resume","dateCreated":"2022-06-01T00:00:00Z"}`)
	e.CandidateFile("32", "132", "CV Tan.txt", "text/plain", []byte(tanCV),
		`{"attachmentId":132,"fileName":"CV Tan.txt","type":"Resume","dateCreated":"2021-01-01T00:00:00Z"}`)
	e.CandidateFile("33", "133", "Priya CV.pdf", "application/pdf", minimalPDF,
		`{"attachmentId":133,"fileName":"Priya CV.pdf","type":"Resume","dateCreated":"2021-02-01T00:00:00Z"}`)
	e.CandidateFile("34", "134", "Cover letter.txt", "text/plain", []byte("Dear hiring manager, made-up letter."),
		`{"attachmentId":134,"fileName":"Cover letter.txt","type":"CoverLetter"}`)
	return e
}

func nothing() nullable.Nullable[api.SourcedText] { return nullable.NewNullNullable[api.SourcedText]() }

// readProfile is a reading as the Python worker sends it.
func readProfile(name, email string, jobs ...api.ParsedJob) api.ParsedProfile {
	return api.ParsedProfile{Parser: "rules@1", FullName: sourced(name, name), Email: sourced(email, email),
		Phone: nothing(), LinkedinUrl: nothing(), Location: nothing(), Nationality: nothing(), ResidenceCountry: nothing(),
		Industry: nothing(), NoticePeriod: nothing(), Skills: []api.SourcedText{}, Experience: append([]api.ParsedJob{}, jobs...),
		Education: []api.ParsedEducation{}}
}

// answerCVRead plays the AI worker reading personID's résumé, and returns
// the job it was given.
func answerCVRead(t *testing.T, a *testApp, conn *pgx.Conn, personID string, profile api.ParsedProfile, tokens int) api.JobadderCvReadJob {
	t.Helper()
	job := claimAIJobWhere(t, conn, "personId", personID)
	require.Equal(t, string(api.JobKindJobadderCvRead), job.Kind)
	var payload api.JobadderCvReadJob
	require.NoError(t, json.Unmarshal(job.Payload, &payload))
	answerAIJob(t, a, conn, job, api.JobKindJobadderCvReadDone, api.JobadderCvReadDoneJob{PersonId: personID,
		Profile: nullable.NewNullableWithValue(profile), ErrorMessage: nullable.NewNullNullable[string](), AiTokens: &tokens, RunKey: payload.RunKey})
	return payload
}

func (a *testApp) readArchiveCVs(token string, body map[string]any) api.JobadderCvReadQueued {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/jobadder/cv-check/read", token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderCvReadQueued
	res.JSON(&out)
	return out
}

func (a *testApp) cvCheck(token string) (api.JobadderCvCheck, map[string]int) {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/cv-check", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderCvCheck
	res.JSON(&out)
	groups := map[string]int{}
	for _, g := range out.Groups {
		groups[string(g.Field)+" "+string(g.Kind)+" "+string(g.State)] = g.Count
	}
	return out, groups
}

func (a *testApp) cvFixes(token, field, kind, state string) []api.JobadderCvFix {
	a.t.Helper()
	q := url.Values{"field": {field}, "kind": {kind}, "state": {state}}
	res := a.request(http.MethodGet, "/v1/jobadder/cv-check/fixes?"+q.Encode(), token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderCvFixList
	res.JSON(&out)
	return out.Items
}

func (a *testApp) decideCV(token string, d api.JobadderCvDecision) int {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/jobadder/cv-check/decide", token, d)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderCvDecided
	res.JSON(&out)
	return out.Changed
}

func TestTheArchivesResumesAreReadSortedReviewedAndUsedWhenBroughtIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	conn := aiConnection(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	nurul, tan, priya := archivePerson(t, tenant.ID, "31"), archivePerson(t, tenant.ID, "32"), archivePerson(t, tenant.ID, "33")

	require.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/jobadder/cv-check/read", recruiter, map[string]any{}).Status)
	require.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/jobadder/cv-check", recruiter, nil).Status)
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 3, NoResume: 1}, a.readArchiveCVs(owner, map[string]any{}))
	assert.Equal(t, api.JobadderCvReadQueued{AlreadyRead: 3, NoResume: 1}, a.readArchiveCVs(owner, map[string]any{}), "never read twice unless asked")
	check, _ := a.cvCheck(owner)
	assert.Equal(t, api.JobadderCvCheck{People: 4, WithResume: 3, Reading: 3, Groups: []api.JobadderCvGroup{}}, check, "a cover letter is no résumé")

	// Priya's PDF: its text taken out by the AI worker first.
	extract := claimAIJobWhere(t, conn, "personId", priya)
	require.Equal(t, string(api.JobKindJobadderCvExtract), extract.Kind)
	answerAIJob(t, a, conn, extract, api.JobKindJobadderCvExtracted, api.JobadderCvExtractedJob{PersonId: priya, RunKey: runKeyOf(t, extract.Payload),
		Status: api.ExtractionStatusExtracted, Text: nullable.NewNullableWithValue(priyaCV), Extractor: "test@1",
		ErrorMessage: nullable.NewNullNullable[string]()})

	job := answerCVRead(t, a, conn, nurul, readProfile("Nurul Huda binti Azman", "nurul.huda@example.test", api.ParsedJob{
		Title: sourced("Senior Accountant", "Senior Accountant"), Company: sourced("Contoh Logistik Sdn Bhd", "Contoh Logistik Sdn Bhd"),
		Dates: sourced("Mar 2021 - Present", "Mar 2021 - Present"), StartDate: nullable.NewNullableWithValue("2021-03"),
		EndDate: nullable.NewNullNullable[string](), Current: true}), 0)
	assert.Equal(t, strings.TrimSpace(nurulCV), job.Text)
	assert.False(t, *job.UseAi, "the AI is off")
	assert.Nil(t, job.AiText)
	job = answerCVRead(t, a, conn, tan, readProfile("Lim Kok Seng", "lim.ks@example.test"), 0)
	assert.Contains(t, job.Text, "Lim Kok Seng")
	answerCVRead(t, a, conn, priya, readProfile("Priya a/p Subramaniam", "priya.s@example.test"), 0)

	check, groups := a.cvCheck(owner)
	assert.Equal(t, 3, check.Read)
	assert.Equal(t, 0, check.Reading)
	assert.Equal(t, map[string]int{"name conflict pending": 1, "name fix accepted": 2, "title fix accepted": 1, "employer fix accepted": 1}, groups,
		"Tan's other fields are not taken from someone else's CV; emails JobAdder has stay")
	names := map[string]api.JobadderCvFix{}
	for _, f := range a.cvFixes(owner, "name", "fix", "accepted") {
		names[f.PersonId] = f
	}
	assert.Equal(t, "Resume", names[nurul].JobadderValue.MustGet())
	assert.Equal(t, "Nurul Huda binti Azman", names[nurul].CvValue)
	assert.Equal(t, api.JobadderCvReasonJunk, names[nurul].Reason)
	assert.Equal(t, api.JobadderCvReasonFuller, names[priya].Reason)
	conflict := a.cvFixes(owner, "name", "conflict", "pending")
	require.Len(t, conflict, 1)
	assert.Equal(t, "Tan Wei Ming", conflict[0].JobadderValue.MustGet())
	assert.Equal(t, "Lim Kok Seng", conflict[0].CvValue)

	// The review: Priya's name skipped (the reader read it wrong, say);
	// Nurul's title undone and accepted again; a fix is never pending.
	skip := []string{priya}
	assert.Equal(t, 1, a.decideCV(owner, api.JobadderCvDecision{Field: "name", Kind: "fix", State: "accepted", Accept: false, PersonIds: &skip}))
	one := []string{nurul}
	assert.Equal(t, 1, a.decideCV(owner, api.JobadderCvDecision{Field: "title", Kind: "fix", State: "accepted", Accept: false, PersonIds: &one}))
	assert.Equal(t, 1, a.decideCV(owner, api.JobadderCvDecision{Field: "title", Kind: "fix", State: "skipped", Accept: true}), "Accept all")
	res := a.request(http.MethodPost, "/v1/jobadder/cv-check/decide", owner, api.JobadderCvDecision{Field: "name", Kind: "fix", State: "pending", Accept: true})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)

	var personCheck api.JobadderPersonCvCheck
	a.request(http.MethodGet, "/v1/jobadder/people/"+nurul+"/cv-check", recruiter, nil).JSON(&personCheck)
	assert.Equal(t, api.JobadderCvReadingStatusRead, personCheck.Status)
	assert.Equal(t, "Resume.txt", personCheck.FileName.MustGet())
	assert.Len(t, personCheck.Fixes, 3)

	// Search shows the CV's name and finds them by either.
	for _, q := range []string{"Nurul Huda", "Resume"} {
		found := a.searchArchive(recruiter, q)
		require.Len(t, found.Items, 1, q)
		assert.Equal(t, "Nurul Huda binti Azman", found.Items[0].FullName)
		assert.Equal(t, "Resume", *found.Items[0].JobadderName)
	}

	// Brought in: the accepted fixes used, JobAdder's values kept on the archive row.
	brought := a.bringIn(recruiter, nurul)
	var c api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+brought.CandidateId, recruiter, nil).JSON(&c)
	assert.Equal(t, "Nurul", c.FirstName)
	assert.Equal(t, "Huda binti Azman", c.LastName)
	assert.Equal(t, "Senior Accountant", c.CurrentTitle.MustGet())
	assert.Equal(t, "Contoh Logistik Sdn Bhd", c.CurrentCompany.MustGet())
	found := a.searchArchive(recruiter, "Resume")
	require.Len(t, found.Items, 1, "JobAdder's name still finds them")
	assert.Equal(t, brought.CandidateId, *found.Items[0].CandidateId)
	assert.Zero(t, a.decideCV(owner, api.JobadderCvDecision{Field: "employer", Kind: "fix", State: "accepted", Accept: false}),
		"once brought in, what was used stays")
	page, _ := a.archivePage(recruiter, nurul)
	assert.Equal(t, "Resume", page.FullName, "JobAdder's record as written")

	tanBrought := a.bringIn(recruiter, tan)
	a.request(http.MethodGet, "/v1/candidates/"+tanBrought.CandidateId, recruiter, nil).JSON(&c)
	assert.Equal(t, "Tan", c.FirstName, "a conflict changes nothing until a person accepts it")

	// Priya's skipped name: kept as a correction of the reading, for the CV reader to learn from.
	priyaBrought := a.bringIn(recruiter, priya)
	a.request(http.MethodGet, "/v1/candidates/"+priyaBrought.CandidateId, recruiter, nil).JSON(&c)
	assert.Equal(t, "Priya", c.FirstName)
	assert.Equal(t, "corrected", adminText(t, `SELECT kind FROM cv_reading_correction WHERE tenant_id = $1 AND candidate_id = $2 AND field = 'name'`,
		tenant.ID, priyaBrought.CandidateId))

	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(action || ' ' || changes::text, E'\n') FROM audit_log
		WHERE tenant_id = $1 AND (action LIKE 'jobadder.cv%' OR action = 'jobadder.brought_in')`, tenant.ID).Scan(&audit))
	assert.Contains(t, audit, `"fromCV": ["employer", "name", "title"]`)
	for _, never := range []string{"123457", "9,876", "Lim Kok Seng", "Nurul", "Subramaniam"} {
		assert.NotContains(t, audit, never, "ids, counts and field names only")
	}
}

func TestReadingAnArchiveResumeWithTheAIKeepsSalaryOutAndCountsOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	conn := aiConnection(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	tan := archivePerson(t, tenant.ID, "32")
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 1, WithAi: 1}, a.readArchiveCVs(admin, map[string]any{"limit": 1, "aiCvs": 1}),
		"the AI was chosen for one: Tan, the most recently active")
	for range 2 { // the other two, by the rules (in the order of their ids: random within a millisecond)
		next := a.readArchiveCVs(admin, map[string]any{"limit": 1})
		assert.Equal(t, 1, next.Queued)
		assert.Zero(t, next.WithAi)
	}
	assert.Equal(t, api.JobadderCvReadQueued{AlreadyRead: 3, NoResume: 1}, a.readArchiveCVs(admin, map[string]any{"limit": 1}),
		"nobody is queued twice")
	spent := 900
	job := answerCVRead(t, a, conn, tan, readProfile("Lim Kok Seng", "lim.ks@example.test"), spent)
	assert.True(t, *job.UseAi)
	require.NotNil(t, job.AiText)
	assert.NotContains(t, *job.AiText, "9,876", "salary never goes to the AI")
	assert.Contains(t, job.Text, "9,876", "quotes still come from the saved text")
	// The same result again (a retried job): its AI use counts once.
	again, err := json.Marshal(api.JobadderCvReadDoneJob{PersonId: tan, Profile: nullable.NewNullableWithValue(readProfile("Lim Kok Seng", "lim.ks@example.test")),
		ErrorMessage: nullable.NewNullNullable[string](), AiTokens: &spent, RunKey: job.RunKey})
	require.NoError(t, err)
	_, err = conn.Exec(context.Background(), `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenant.ID, string(api.JobKindJobadderCvReadDone), string(again))
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	var status api.AssistantStatus
	a.request(http.MethodGet, "/v1/assistant", admin, nil).JSON(&status)
	assert.EqualValues(t, 900, status.UsedTokens, "reading the archive's résumés spends the company's allowance, once a reading")
	_, groups := a.cvCheck(admin)
	assert.Equal(t, 1, groups["name conflict pending"])
}

func TestAnArchiveResumeThatCannotBeReadIsCountedAndReadAgainWhenAsked(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	conn := aiConnection(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	priya := archivePerson(t, tenant.ID, "33")
	a.readArchiveCVs(owner, map[string]any{})

	failAIJob(t, conn, claimAIJobWhere(t, conn, "personId", priya), true, "made-up failure")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var got api.JobadderPersonCvCheck
	a.request(http.MethodGet, "/v1/jobadder/people/"+priya+"/cv-check", owner, nil).JSON(&got)
	assert.Equal(t, api.JobadderCvReadingStatusFailed, got.Status)
	check, _ := a.cvCheck(owner)
	assert.Equal(t, 1, check.Failed)

	assert.Equal(t, 0, a.readArchiveCVs(owner, map[string]any{}).Queued)
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 1, AlreadyRead: 2, NoResume: 1}, a.readArchiveCVs(owner, map[string]any{"again": true}),
		"read again when asked; those being read are not queued twice")
	a.request(http.MethodGet, "/v1/jobadder/people/"+priya+"/cv-check", owner, nil).JSON(&got)
	assert.Equal(t, api.JobadderCvReadingStatusExtracting, got.Status)
}

// Who an archive person already is in HyPlug is checked with the name,
// email and phone their CV gave them (as accepted), as their bring-in will
// be: on the archive's list and on their page (before 1.206.2 only with
// JobAdder's, so someone their CV said was here already showed as new).
func TestWhoIsInHyPlugAlreadyGoesByWhatTheirCVFixed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	conn := aiConnection(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	hafiz := a.createCandidate(recruiter, map[string]any{"firstName": "Hafiz", "lastName": "Rahim", "email": "hafiz.r@example.test"})
	siti := a.createCandidate(recruiter, map[string]any{"firstName": "Siti", "lastName": "Aminah", "phone": "+60125550199"})
	e := jobaddertest.New()
	e.Candidate("41", `{"candidateId":41,"firstName":"Hafiz","lastName":"Rahim","updatedAt":"2021-01-01T00:00:00Z"}`)
	e.Candidate("42", `{"candidateId":42,"firstName":"CV","lastName":"Final","updatedAt":"2020-01-01T00:00:00Z"}`)
	e.CandidateFile("41", "141", "Hafiz.txt", "text/plain", []byte("Hafiz Rahim\nhafiz.r@example.test\n"),
		`{"attachmentId":141,"fileName":"Hafiz.txt","type":"Resume"}`)
	e.CandidateFile("42", "142", "CV Final.txt", "text/plain", []byte("Siti Aminah\n+60 12-555 0199\n"),
		`{"attachmentId":142,"fileName":"CV Final.txt","type":"Resume"}`)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	hafizRow, sitiRow := archivePerson(t, tenant.ID, "41"), archivePerson(t, tenant.ID, "42")
	list := a.archiveList(recruiter, "")
	require.Len(t, list.Items, 2)
	assert.True(t, list.Items[0].InHyplug.IsNull(), "JobAdder has no email or phone for them")

	assert.Equal(t, 2, a.readArchiveCVs(owner, map[string]any{}).Queued)
	answerCVRead(t, a, conn, hafizRow, readProfile("Hafiz Rahim", "hafiz.r@example.test"), 0)
	sitiCV := readProfile("Siti Aminah", "")
	sitiCV.Email, sitiCV.Phone = nothing(), sourced("+60 12-555 0199", "+60 12-555 0199")
	answerCVRead(t, a, conn, sitiRow, sitiCV, 0)

	seen := map[string]api.JobadderMatch{}
	for _, p := range a.archiveList(recruiter, "").Items {
		if p.InHyplug.IsSpecified() && !p.InHyplug.IsNull() {
			seen[p.FullName] = p.InHyplug.MustGet()
		}
	}
	assert.Equal(t, map[string]api.JobadderMatch{
		"Hafiz Rahim": {CandidateId: hafiz.Id, CandidateName: "Hafiz Rahim", By: "email"},
		"Siti Aminah": {CandidateId: siti.Id, CandidateName: "Siti Aminah", By: "phone"},
	}, seen, "by the email and the phone (with the name) their CV gave them")
	assert.Equal(t, []string{"Hafiz Rahim", "Siti Aminah"}, archiveNames(a.archiveList(recruiter, "show=in_hyplug")))
	for row, want := range map[string]string{hafizRow: hafiz.Id, sitiRow: siti.Id} {
		page, _ := a.archivePage(recruiter, row)
		require.False(t, page.InHyplug.IsNull(), "their page says it too")
		assert.Equal(t, want, page.InHyplug.MustGet().CandidateId)
	}

	// And their bring-in joins that candidate, as said.
	assert.Equal(t, siti.Id, a.bringIn(recruiter, sitiRow).CandidateId)
}
