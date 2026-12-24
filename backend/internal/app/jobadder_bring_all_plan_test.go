package app_test

// What the question before Bring in everyone says, and whose the new
// candidates are (1.262.0): only résumés HyPlug takes count as still to be
// checked and as room needed, the nightly backups all count, and everyone who
// owns some of them is named. Made-up people and files only.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestTheQuestionCountsOnlyResumesHyPlugTakes(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	conn := aiConnection(t)
	a.modules.Jobadder.LimitBringAll(func(l *jobadder.BringAllLimits) {
		l.People, l.OthersFor, l.Free = 100, aloneFor, func(string) int64 { return 50 << 30 }
	})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(`"firstName":"Dana","lastName":"Lim"`, `"firstName":"Arif","lastName":"Rahman"`, `"firstName":"Mei","lastName":"Tan"`,
		`"firstName":"Farah","lastName":"Aziz"`, `"firstName":"Kamal","lastName":"Idris"`)
	resume(e, "1", "10", "Dana CV.pdf", "Resume", "2024-01-01")
	resume(e, "2", "20", "Arif letter.pdf", "CoverLetter", "2024-01-01")
	resume(e, "3", "30", "Mei licence.pdf", "Licence", "2024-01-01")
	e.CandidateFile("4", "40", "Farah scan.pdf", "application/pdf", append(append([]byte{}, minimalPDF...), bytes.Repeat([]byte("%"), 10<<20)...),
		`{"attachmentId":40,"fileName":"Farah scan.pdf","type":"Resume"}`) // larger than HyPlug takes: it stays on her JobAdder page
	for i := range 6 { // a profile has room for four
		resume(e, "5", fmt.Sprint(50+i), fmt.Sprintf("Kamal CV %d.pdf", i), "Resume", fmt.Sprintf("20%d-01-01", 10+i))
	}
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	size := func(name string, bytes int64) {
		seedAdmin(t, `UPDATE jobadder_file SET size_bytes = $3 WHERE tenant_id = $1 AND file_name LIKE $2`, tenant.ID, name, bytes)
	}
	size("Mei licence%", 60<<30)
	size("Kamal CV%", 1000)
	size("Dana CV%", 500)

	plan := a.bringAllPlan(owner)
	assert.Equal(t, [4]int{5, 2, 2, 5}, [4]int{plan.People, plan.WithResume, plan.NotChecked, plan.Files},
		"only Dana and Kamal have a résumé to read; hers and four of his come along")
	assert.EqualValues(t, 4500, plan.FilesBytes)
	assert.True(t, plan.EnoughRoom, "what is never copied needs no room")
	assert.Equal(t, 14, plan.BackupsKept)

	// The two read: the question does not go on asking for the check, which never reads the others' files.
	a.readArchiveCVs(owner, map[string]any{})
	assert.Equal(t, [2]int{0, 2}, [2]int{a.bringAllPlan(owner).NotChecked, a.bringAllPlan(owner).Checking})
	for id, name := range map[string]string{"1": "Dana Lim", "5": "Siti Nadia Omar"} { // Kamal's names someone else
		person, email := archivePerson(t, tenant.ID, id), "person"+id+"@example.test"
		extract := claimAIJobWhere(t, conn, "personId", person)
		answerAIJob(t, a, conn, extract, api.JobKindJobadderCvExtracted, api.JobadderCvExtractedJob{PersonId: person, RunKey: runKeyOf(t, extract.Payload),
			Status: api.ExtractionStatusExtracted, Text: nullable.NewNullableWithValue(name + "\n" + email), Extractor: "test@1",
			ErrorMessage: nullable.NewNullNullable[string]()})
		answerCVRead(t, a, conn, person, readProfile(name, email), 0)
	}
	plan = a.bringAllPlan(owner)
	assert.Equal(t, [3]int{0, 0, 1}, [3]int{plan.NotChecked, plan.Checking, plan.FixesWaiting},
		"Kamal's name waits for a decision; Dana's email, which JobAdder lacks, is taken from hers")

	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{5, 5, 3}, [3]int{run.Made, run.FilesAdded, run.ResumesLeft}, "too large for a profile, or older than Kamal's newest four")
}

// The database and HyPlug read what a file is in the same way.
func TestTheDatabaseTellsAResumeAsHyPlugDoes(t *testing.T) {
	t.Parallel()
	for _, meta := range []string{
		`{"type":"Resume"}`, `{"type":"resume "}`, `{"type":"FormattedResume"}`, `{"type":"Formatted Resume"}`, `{"type":"CV"}`, `{"type":"OriginalCV"}`,
		`{"type":"CVFormatted"}`, `{"type":"my-cv_2024"}`, `{"type":"Résumé"}`, `{"type":"CoverLetter"}`, `{"type":"Cover Letter"}`, `{"type":"Licence"}`,
		`{"type":"Reference"}`, `{"type":"Presumed"}`, `{"type":"CVs"}`, `{"type":"cvc"}`, `{"type":"Passport / CV"}`, `{"type":""}`, `{"type":"  "}`,
		`{"type":null}`, `{"type":7}`, `{"type":["Resume"]}`, `{"type":{"name":"Resume"}}`, `{"type":{"name":"Cover letter"}}`, `{"type":{"id":3}}`,
		`{"type":"\u0000"}`, `{"type":"Cover\u0000Letter"}`, `{"type":"Re\u0073ume"}`, `{"fileName":"Dana.pdf"}`, `{}`, `[]`, `"Resume"`, `not json`, ``,
		`{"type":"CoverLetter","type":"Resume"}`,
	} {
		want := jobadder.TakenAsCV(jobadder.FileKind(json.RawMessage(meta)))
		assert.Equal(t, fmt.Sprint(want), adminText(t, `SELECT app_jobadder_is_resume($1)::text`, meta), "%s", meta)
	}
}

func TestEveryoneWhoOwnsSomeOfThemIsNamed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin]
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(9), false)
	require.NoError(t, err)
	run := a.startBringAll(admin.Token)
	assert.Empty(t, run.Owners)
	for _, next := range []string{owner.Token, admin.Token} { // two each: the admin, the owner, and the admin again to the end
		require.True(t, a.oneCoreJob(tenant.ID))
		a.bringAllDo(admin.Token, http.MethodPost, "/"+run.Id+"/pause", http.StatusOK)
		a.bringAllDo(next, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	}
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner.Token)
	require.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	require.Len(t, run.Owners, 2, "%v", run.Owners)
	assert.Equal(t, api.JobadderBringOwner{Person: api.JobadderBringPerson{Id: admin.ID, Name: "Test admin"}, Made: 7}, run.Owners[0], "the most first")
	assert.Equal(t, api.JobadderBringOwner{Person: api.JobadderBringPerson{Id: owner.ID, Name: "Test owner", You: true}, Made: 2}, run.Owners[1])
	for id, n := range map[string]string{admin.ID: "7", owner.ID: "2"} {
		assert.Equal(t, n, adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1 AND owner_id = $2`, tenant.ID, id))
	}
}
