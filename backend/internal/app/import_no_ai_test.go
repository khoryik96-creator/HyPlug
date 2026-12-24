package app_test

// Nothing an import does asks the paid AI (1.254.15): the owner's 80,000
// people from JobAdder must not use up the month's AI. Every way an import
// could cause a paid call is walked here through the real API, with a
// stand-in for the AI worker that does all of a company's AI jobs and counts
// those that would ask its provider. Made-up people and résumés only.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// countingAI plays a company's AI worker with a provider that only counts:
// done is every job done, paid those that asked the provider, by kind.
type countingAI struct {
	t        *testing.T
	a        *testApp
	conn     *pgx.Conn
	tenantID string
	text     string // what a PDF says
	done     map[api.JobKind]int
	paid     map[api.JobKind]int
	answers  []api.AiAnswer // what the provider answers about a CV
	readCVs  []api.DocumentParseCvJob
}

func newCountingAI(t *testing.T, a *testApp, tenantID string) *countingAI {
	t.Helper()
	return &countingAI{t: t, a: a, conn: aiConnFor(t), tenantID: tenantID, text: meiCV, done: map[api.JobKind]int{}, paid: map[api.JobKind]int{}}
}

// freeKinds never ask the provider, however they are queued.
var freeKinds = map[api.JobKind]bool{
	api.JobKindDocumentExtractText: true, api.JobKindJobadderCvExtract: true, api.JobKindDocumentRenderPdf: true,
	api.JobKindMeaningReadCandidates: true, api.JobKindMeaningReadQuery: true, api.JobKindDocumentRecheckCv: true,
	api.JobKindCvReaderFeatures: true, api.JobKindCvReaderFit: true,
}

// A claim moves only the job it takes to the front of the line. The others of
// its kind, left there too, were taken for a moment by the next test's claim,
// and work, looking then, thought all was done.
func TestAClaimLeavesTheOthersInTheirPlace(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	candidate := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	for _, tag := range []string{"first", "second", "third"} {
		uploadCV(t, a, token, candidate.Id, tag)
	}
	_, ok := claimAIJobOfKind(t, aiConnFor(t), tenant.ID, api.JobKindDocumentExtractText)
	require.True(t, ok)
	var waiting, inFront int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*), count(*) FILTER (WHERE run_after < now() - interval '30 minutes')
		FROM job WHERE tenant_id = $1 AND kind = $2 AND status = 'pending'`, tenant.ID, string(api.JobKindDocumentExtractText)).Scan(&waiting, &inFront))
	assert.Equal(t, 2, waiting)
	assert.Zero(t, inFront, "another test's claim would take these first")
}

// work does the company's core and AI jobs until none is left.
func (w *countingAI) work() {
	w.t.Helper()
	ctx := context.Background()
	for range 60 {
		runCoreJobsUntilIdle(w.t, w.a, w.tenantID)
		var kind api.JobKind
		err := testutil.Current.Admin.QueryRow(ctx, `SELECT kind FROM job WHERE tenant_id = $1 AND queue = 'ai' AND status = 'pending'
			ORDER BY priority, id LIMIT 1`, w.tenantID).Scan(&kind)
		if err != nil {
			require.ErrorIs(w.t, err, pgx.ErrNoRows)
			return
		}
		switch kind {
		case api.JobKindMeaningReadCandidates:
			w.done[kind] += readByMeaning(w.t, w.a, w.conn, w.tenantID)
		case api.JobKindMeaningReadQuery:
			readSearch(w.t, w.a, w.conn, w.tenantID, api.MeaningUnderstood{Role: str("sap fico business analyst"), Family: str("finance")})
			w.done[kind]++
		default:
			job, ok := claimAIJobOfKind(w.t, w.conn, w.tenantID, kind)
			require.True(w.t, ok)
			w.done[kind]++
			w.do(job)
		}
	}
	w.t.Fatal("the AI jobs never ended")
}

// do does one job, counting it when it asks the provider.
func (w *countingAI) do(job claimedJob) {
	w.t.Helper()
	kind := api.JobKind(job.Kind)
	var said struct {
		DocumentID string         `json:"documentId"`
		PersonID   string         `json:"personId"`
		UseAi      bool           `json:"useAi"`
		AiAnswers  []api.AiAnswer `json:"aiAnswers"`
	}
	require.NoError(w.t, json.Unmarshal(job.Payload, &said))
	readsCV := kind == api.JobKindDocumentParseCv || kind == api.JobKindJobadderCvRead
	tokens := 0
	// A CV's questions answered before are not asked again (test_ai_answers.py).
	if (readsCV && said.UseAi && len(said.AiAnswers) == 0) || (!readsCV && !freeKinds[kind]) {
		w.paid[kind]++
		tokens = 900
	}
	profile := nullable.NewNullableWithValue(cvProfile("Kuala Lumpur"))
	none := nullable.NewNullNullable[string]()
	var answers *[]api.AiAnswer
	if tokens > 0 && w.answers != nil {
		answers = &w.answers
	} else if len(said.AiAnswers) > 0 {
		answers = &said.AiAnswers
	}
	switch kind {
	case api.JobKindDocumentExtractText:
		answerAIJob(w.t, w.a, w.conn, job, api.JobKindDocumentTextExtracted, extractedText(said.DocumentID, w.text))
	case api.JobKindJobadderCvExtract:
		answerAIJob(w.t, w.a, w.conn, job, api.JobKindJobadderCvExtracted, api.JobadderCvExtractedJob{PersonId: said.PersonID,
			RunKey: runKeyOf(w.t, job.Payload), Status: api.ExtractionStatusExtracted, Text: nullable.NewNullableWithValue(w.text),
			Extractor: "test@1", ErrorMessage: none})
	case api.JobKindDocumentParseCv:
		var asked api.DocumentParseCvJob
		require.NoError(w.t, json.Unmarshal(job.Payload, &asked))
		w.readCVs = append(w.readCVs, asked)
		answerAIJob(w.t, w.a, w.conn, job, api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{DocumentId: said.DocumentID,
			Profile: profile, ErrorMessage: none, AiTokens: &tokens, RunKey: asked.RunKey, AiAnswers: answers})
	case api.JobKindJobadderCvRead:
		var asked api.JobadderCvReadJob
		require.NoError(w.t, json.Unmarshal(job.Payload, &asked))
		answerAIJob(w.t, w.a, w.conn, job, api.JobKindJobadderCvReadDone, api.JobadderCvReadDoneJob{PersonId: said.PersonID,
			Profile: profile, ErrorMessage: none, AiTokens: &tokens, RunKey: asked.RunKey, AiAnswers: answers})
	default: // its answer does not matter here, only that it was asked
		var completed bool
		require.NoError(w.t, w.conn.QueryRow(context.Background(), `SELECT job_complete($1, 'python-test')`, job.ID).Scan(&completed))
	}
}

// fivePeople is a made-up archive: Dana (a PDF résumé), Arif (text), Mei
// twice (as JobAdder sometimes keeps someone) and Hafiz.
func fivePeople() *jobaddertest.Export {
	e := jobaddertest.New()
	person := func(id, record, file, contentType string, data []byte) {
		e.Candidate(id, record)
		e.CandidateFile(id, "1"+id, file, contentType, data, `{"attachmentId":1`+id+`,"fileName":"`+file+`","type":"Resume"}`)
	}
	person("61", `{"candidateId":61,"firstName":"Dana","lastName":"Lim","email":"dana.lim@example.test","updatedAt":"2024-06-01T00:00:00Z",`+
		`"employment":{"current":{"position":"SAP FICO Analyst"}}}`, "Dana.pdf", "application/pdf", minimalPDF)
	person("62", `{"candidateId":62,"firstName":"Arif","lastName":"Rahman","email":"arif.rahman@example.test","updatedAt":"2023-06-01T00:00:00Z"}`,
		"Arif.txt", "text/plain", []byte("Arif Rahman\narif.rahman@example.test\n"+arifCV))
	person("63", `{"candidateId":63,"firstName":"Mei","lastName":"Tan","email":"mei.tan@example.test","updatedAt":"2022-06-01T00:00:00Z"}`,
		"Mei.txt", "text/plain", []byte("Mei Tan\nmei.tan@example.test\n"+meiCV))
	person("64", `{"candidateId":64,"firstName":"Mei","lastName":"Tan","email":"MEI.TAN@example.test","updatedAt":"2021-06-01T00:00:00Z"}`,
		"Mei older.txt", "text/plain", []byte("Mei Tan\nmei.tan@example.test\nSAP analyst\n"))
	person("65", `{"candidateId":65,"firstName":"Hafiz","lastName":"Osman","email":"hafiz.osman@example.test","updatedAt":"2020-06-01T00:00:00Z"}`,
		"Hafiz.txt", "text/plain", []byte("Hafiz Osman\nhafiz.osman@example.test\nWarehouse supervisor\n"))
	return e
}

// Reading the archive's CVs, bringing in one, many, someone JobAdder keeps
// twice and someone already here on an open job: all read, found for the
// job, and not one paid question. A person's own upload is read with the AI
// as before, and is the only one that waits for the new-CV check.
func TestReadingTheArchiveAndBringingPeopleInAsksNoPaidAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	arif := a.createCandidate(rec, map[string]any{"firstName": "Arif", "lastName": "Rahman", "email": "arif.rahman@example.test"})
	a.addToJob(rec, job.Id, arif.Id) // his CV read would start a fit score on this job
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	person := func(id string) string { return archivePerson(t, tenant.ID, id) }

	ai := newCountingAI(t, a, tenant.ID)
	ai.work()
	clear(ai.paid) // the industry of the company a recruiter added just now
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 5}, a.readArchiveCVs(owner, map[string]any{}))
	ai.work()
	assert.Equal(t, 5, ai.done[api.JobKindJobadderCvRead], "every résumé is read")
	assert.Empty(t, ai.paid, "by the free rules")

	dana := a.bringIn(rec, person("61"))
	joined := a.bringIn(rec, person("62"))
	assert.Equal(t, arif.Id, joined.CandidateId, "joined to the candidate already here")
	both := a.bringIn(rec, person("63"))
	assert.Equal(t, 1, both.AlsoBrought, "JobAdder's two records of her, together")
	a.bringBatch(rec, map[string]any{"matching": map[string]any{"show": "all"}}, http.StatusAccepted)
	ai.work()
	assert.Equal(t, 5, ai.done[api.JobKindDocumentParseCv], "every CV brought in is read")
	assert.Empty(t, ai.paid, "no CV reading, fit score or check of a new profile")
	assert.Empty(t, a.matches(rec, "jobId="+job.Id).Items)
	profiles, runs := waitingProfiles(t, tenant.ID)
	assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs}, "none waits for the new-CV check")
	assert.Zero(t, autoCheck(t, a, owner).CheckedToday)
	assert.Zero(t, a.usedThisMonth(owner))
	found := false
	for _, it := range suggestionsFor(t, a, rec, job.Id).Items {
		found = found || it.CandidateId == dana.CandidateId
	}
	assert.True(t, found, "still among the job's possible candidates")

	// A recruiter's own CV: read with the AI, and checked against the open jobs.
	own := a.createCandidate(rec, map[string]any{"firstName": "Priya", "currentTitle": "SAP FICO Analyst"})
	res := a.upload("/v1/candidates/"+own.Id+"/documents", rec, "original", "priya.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	ai.work()
	assert.Equal(t, map[api.JobKind]int{api.JobKindDocumentParseCv: 1}, ai.paid)
	profiles, _ = waitingProfiles(t, tenant.ID)
	assert.Equal(t, 1, profiles)
}

// What the AI answered about a résumé in the archive (an owner chose it) is
// given back when the person is brought in: the same text is never paid for
// twice, and its salary never leaves.
func TestAnAnswerPaidForInTheArchiveIsGivenBackWhenBroughtIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	ai := newCountingAI(t, a, tenant.ID)
	ai.answers = []api.AiAnswer{{Key: "c3" + "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd", Text: `{"jobs": []}`}}
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 3, NoResume: 1, WithAi: 1}, a.readArchiveCVs(owner, map[string]any{"aiCvs": 1}))
	ai.work()
	assert.Equal(t, map[api.JobKind]int{api.JobKindJobadderCvRead: 1}, ai.paid, "one was chosen: the most recently active")

	for _, id := range []string{"32", "31"} {
		a.bringIn(owner, archivePerson(t, tenant.ID, id))
	}
	ai.work()
	assert.Equal(t, map[api.JobKind]int{api.JobKindJobadderCvRead: 1}, ai.paid, "nothing more is paid for")
	require.Len(t, ai.readCVs, 2)
	tan, nurul := ai.readCVs[0], ai.readCVs[1]
	assert.False(t, *tan.UseAi)
	require.NotNil(t, tan.AiAnswers, "the answers paid for in the archive")
	assert.Equal(t, ai.answers, *tan.AiAnswers)
	assert.NotContains(t, *tan.AiText, "9,876")
	assert.Nil(t, nurul.AiAnswers, "the rules alone read hers")
}

// A person asks the AI for one imported CV, as any CV is read again; HyPlug
// reading it again by itself (newer rules) keeps it to the free rules.
func TestOneImportedCVIsReadWithTheAIOnlyWhenAPersonAsks(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	ai := newCountingAI(t, a, tenant.ID)
	dana := a.bringIn(rec, archivePerson(t, tenant.ID, "61"))
	cv := func() api.Document {
		t.Helper()
		var docs api.DocumentList
		a.request(http.MethodGet, "/v1/candidates/"+dana.CandidateId+"/documents", rec, nil).JSON(&docs)
		require.Len(t, docs.Items, 1)
		return docs.Items[0]
	}
	// Asked for while the free rules are at its details: their reading ends as
	// it began, and the CV still says so, so it can be asked for again.
	text, ok := claimAIJobOfKind(t, ai.conn, tenant.ID, api.JobKindDocumentExtractText)
	require.True(t, ok)
	ai.do(text)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+cv().Id+"/parse", rec, nil).Status)
	ai.work()
	assert.Equal(t, 1, ai.done[api.JobKindDocumentParseCv])
	assert.Empty(t, ai.paid)
	require.NotNil(t, cv().FreeReading)
	assert.True(t, *cv().FreeReading)

	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+cv().Id+"/parse?automatic=true", rec, nil).Status)
	ai.work()
	assert.Equal(t, 2, ai.done[api.JobKindDocumentParseCv])
	assert.Empty(t, ai.paid, "HyPlug's own re-reading stays free")
	require.NotNil(t, cv().FreeReading)

	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+cv().Id+"/parse", rec, nil).Status)
	ai.work()
	assert.Equal(t, map[api.JobKind]int{api.JobKindDocumentParseCv: 1}, ai.paid, "a person asked")
	assert.Nil(t, cv().FreeReading)
}

// A CV that came with an import and was read again for a person, or tagged
// Formatted and back, starts nothing else paid: no fit score for the job they
// are on, no check of a new profile, whatever is read after. A CV of their
// own uploaded since does, as anyone's.
func TestNothingElsePaidStartsFromAnImportedCVReadAgainOrTagged(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	dana := a.createCandidate(rec, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.test",
		"currentTitle": "SAP FICO Analyst"})
	a.addToJob(rec, job.Id, dana.Id)
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	ai := newCountingAI(t, a, tenant.ID)
	require.Equal(t, dana.Id, a.bringIn(rec, archivePerson(t, tenant.ID, "61")).CandidateId)
	ai.work()
	clear(ai.paid) // the industry of the company a recruiter added just now
	docs := func() []api.Document {
		t.Helper()
		var list api.DocumentList
		a.request(http.MethodGet, "/v1/candidates/"+dana.Id+"/documents", rec, nil).JSON(&list)
		return list.Items
	}
	require.Len(t, docs(), 1)
	cv := docs()[0]
	nothingElse := func(why string) {
		t.Helper()
		profiles, runs := waitingProfiles(t, tenant.ID)
		assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs}, "%s: no check of a new profile", why)
		assert.Empty(t, a.matches(rec, "jobId="+job.Id).Items, "%s: no fit score", why)
	}

	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+cv.Id+"/parse", rec, nil).Status)
	ai.work() // a PDF: its text is taken out of the file again, then its details read
	assert.Equal(t, 2, ai.done[api.JobKindDocumentExtractText])
	assert.Equal(t, map[api.JobKind]int{api.JobKindDocumentParseCv: 1}, ai.paid, "the one CV the person asked for")
	nothingElse("read again")

	for _, source := range []string{"formatted", "original"} {
		res := a.request(http.MethodPatch, "/v1/documents/"+cv.Id, rec, map[string]any{"source": source})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		ai.work()
		assert.Equal(t, map[api.JobKind]int{api.JobKindDocumentParseCv: 1}, ai.paid)
		nothingElse("tagged " + source)
	}

	// Their own, uploaded since: scored for their job and checked, as anyone's.
	res := a.upload("/v1/candidates/"+dana.Id+"/documents", rec, "original", "dana.pdf", append(append([]byte{}, minimalPDF...), "\n%2026\n"...))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var own api.Document
	res.JSON(&own)
	ai.work()
	profiles, _ := waitingProfiles(t, tenant.ID)
	assert.Equal(t, 1, profiles)
	assert.Equal(t, 2, ai.paid[api.JobKindDocumentParseCv])
	scored := ai.paid[api.JobKindMatchScore]
	assert.Positive(t, scored, "their fit for the job they are on")
	_, err = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM match_auto_profile WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)

	// Tagged formatted, the imported one is their newest again: nothing starts from it.
	res = a.request(http.MethodPatch, "/v1/documents/"+own.Id, rec, map[string]any{"source": "formatted"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	ai.work()
	assert.Equal(t, scored, ai.paid[api.JobKindMatchScore])
	profiles, _ = waitingProfiles(t, tenant.ID)
	assert.Zero(t, profiles)
}
