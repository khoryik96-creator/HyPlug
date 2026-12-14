package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// learnPerson is a made-up candidate whose CV has a home and a mobile
// number: the rules read the home one, the recruiter keeps the mobile.
type learnPerson struct{ first, last, email, home, mobile, extra string }

func (p learnPerson) cv() string {
	return strings.ToUpper(p.first+" "+p.last) + "\n" + p.email + "\nHome: " + p.home + " | Mobile: " + p.mobile +
		"\nKuala Lumpur\n" + p.extra + "Accounts Executive | Maju Foods Bhd | 2019 - Present\nIFRS\n"
}

func (p learnPerson) profile() api.ParsedProfile {
	read := cvProfile("Kuala Lumpur", cvJob("Accounts Executive", "Maju Foods Bhd", "2019 - Present", "2019", true))
	read.Parser = documents.CVReader
	read.FullName = sourced(p.first+" "+p.last, strings.ToUpper(p.first+" "+p.last))
	read.Email = sourced(p.email, p.email)
	read.Phone = sourced(p.home, p.home)
	read.ReadTwoWays = &[]api.TwoWayReading{{Field: api.TwoWayFieldPhone, Other: api.SourcedText{Value: p.mobile, Quote: p.mobile}}}
	return read
}

// correctedCV reads p's CV for a new candidate and plays the recruiter
// keeping the mobile: one phone correction.
func correctedCV(t *testing.T, a *testApp, token string, p learnPerson) api.Candidate {
	t.Helper()
	c := a.createCandidate(token, map[string]any{"firstName": p.first, "lastName": p.last})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", strings.ToLower(p.first)+"-cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	readNewCV(t, a, aiConnFor(t), doc.Id, p.cv(), p.profile())
	c = getCandidate(t, a, token, c.Id)
	res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{"version": c.Version, "phone": p.mobile})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	return getCandidate(t, a, token, c.Id)
}

// Every name, address and number here is invented.
var (
	aiman = learnPerson{"Aiman", "Rosli", "aiman.rosli@example.com", "+60 3-2111 0001", "+60 12-111 0001", "Expected salary: RM 9,876\n"}
	bella = learnPerson{"Bella", "Tan", "bella.tan@example.com", "+60 3-2111 0002", "+60 12-111 0002", ""}
	chong = learnPerson{"Chong", "Wei", "chong.wei@example.com", "+60 3-2111 0003", "+60 12-111 0003", ""}
	zara  = learnPerson{"Zara", "Quentin", "zara.quentin@example.com", "+60 3-2111 0004", "+60 12-111 0004", ""}
	yusuf = learnPerson{"Yusuf", "Vance", "yusuf.vance@example.com", "+60 3-2111 0005", "+60 12-111 0005", ""}
)

// featureRow is a made-up row of numbers, as the AI worker turns a choice into.
func featureRow(group int, label, fixed bool) api.CvReaderRow {
	return api.CvReaderRow{Group: group, Label: label, Fixed: fixed, Features: []float32{1, 0, 0.5}}
}

// answerFeatureJobs plays the AI worker turning each of run's batches into
// numbers: two rows per CV (the rules' home phone wrong, the mobile right).
// It returns the examples the batches brought.
func answerFeatureJobs(t *testing.T, a *testApp, conn *pgx.Conn, run string, batches int) []api.CvReaderExample {
	t.Helper()
	var examples []api.CvReaderExample
	for range batches {
		job := claimAIJobWhere(t, conn, "runId", run)
		require.Equal(t, string(api.JobKindCvReaderFeatures), job.Kind)
		var asked api.CvReaderFeaturesJob
		require.NoError(t, json.Unmarshal(job.Payload, &asked))
		rows := []api.CvReaderRow{}
		for _, ex := range asked.Examples {
			rows = append(rows, featureRow(ex.Group, false, true), featureRow(ex.Group, true, false))
		}
		examples = append(examples, asked.Examples...)
		answerAIJob(t, a, conn, job, api.JobKindCvReaderFeatured, api.CvReaderFeaturedJob{
			RunId: run, Batch: asked.Batch, Features: "features@1", Rows: api.CvReaderRowsByField{Phone: &rows},
		})
	}
	return examples
}

// answerFitJob plays the AI worker fitting the weights of run: the phone's
// beat the fixed rules on the CVs held out when better, the email's did not.
func answerFitJob(t *testing.T, a *testApp, conn *pgx.Conn, run string, better bool) api.CvReaderFitJob {
	t.Helper()
	job := claimAIJobWhere(t, conn, "runId", run)
	require.Equal(t, string(api.JobKindCvReaderFit), job.Kind)
	var asked api.CvReaderFitJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	learned := 1
	if !better {
		learned = 0
	}
	answerAIJob(t, a, conn, job, api.JobKindCvReaderFitted, api.CvReaderFittedJob{RunId: run, Features: asked.Features, Fields: api.CvReaderFitByField{
		Phone: &api.CvReaderFieldFit{Weights: []float32{0.5, -1.25, 2}, Bias: -0.5, SureFrom: 0.9, Examples: 3, HeldOut: 1,
			LearnedRight: learned, FixedRight: 0, Use: better},
		Email: &api.CvReaderFieldFit{Weights: []float32{0, 0, 0}, SureFrom: 2, Examples: 3, HeldOut: 1, LearnedRight: 1, FixedRight: 1},
	}})
	return asked
}

// The CV reader learns from every company's corrections: a training run
// (hp cv-learn) sends each company's corrected CVs, without salary figures
// and without candidates who withdrew consent or are in the Bin, to the AI
// worker; the weights it fits are kept for the whole server as numbers
// only; and every CV reading after brings them, once trained on enough
// corrections and better than the fixed rules on the CVs held out.
//
// Not parallel: the learned scorer is the whole server's, and every reading
// in any test would bring it.
func TestTheCVReaderLearnsFromEveryCompanysCorrections(t *testing.T) {
	ctx := context.Background()
	admin := testutil.Current.Admin
	t.Cleanup(func() {
		_, _ = admin.Exec(ctx, `DELETE FROM cv_reader_model`)
		_, _ = admin.Exec(ctx, `DELETE FROM cv_reader_run`)
	})
	a := newTestApp(t)
	one := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	two := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	tokenOne, tokenTwo := one.Users[api.RoleRecruiter].Token, two.Users[api.RoleRecruiter].Token
	correctedCV(t, a, tokenOne, aiman)
	correctedCV(t, a, tokenOne, bella)
	withdrew := correctedCV(t, a, tokenOne, zara)
	withdrawConsent(t, a, tokenOne, withdrew.Id)
	correctedCV(t, a, tokenTwo, chong)
	binned := correctedCV(t, a, tokenTwo, yusuf)
	res := a.bin(two.Users[api.RoleOwner].Token, map[string]any{"kind": "candidate", "id": binned.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	_, err := admin.Exec(ctx, `INSERT INTO cv_reader_run (id, started_by, min_corrections, batches, started_at, finished_at)
		VALUES ('OldRun000001', 'weekly', 200, 0, now() - interval '2 years', now() - interval '2 years')`)
	require.NoError(t, err)
	queued, err := app.QueueCVLearning(ctx, admin, app.CVLearnOptions{By: documents.LearnByHand, MinCorrections: 3, Companies: []string{one.ID, two.ID}})
	require.NoError(t, err)
	require.NotEmpty(t, queued.Run)
	var old int
	require.NoError(t, admin.QueryRow(ctx, `SELECT count(*) FROM cv_reader_run WHERE id = 'OldRun000001'`).Scan(&old))
	assert.Zero(t, old, "a year of runs is kept")
	assert.Equal(t, app.CVLearnQueued{Run: queued.Run, CVs: 3, Corrections: 3, Batches: 2}, queued, "both companies' CVs, one phone correction each")

	conn := aiConnFor(t)
	examples := answerFeatureJobs(t, a, conn, queued.Run, 2)
	require.Len(t, examples, 3)
	sent, err := json.Marshal(examples)
	require.NoError(t, err)
	for _, want := range []string{"AIMAN ROSLI", "BELLA TAN", "CHONG WEI", "[salary removed]"} {
		assert.Contains(t, string(sent), want)
	}
	for _, never := range []string{"ZARA", "zara.quentin", "YUSUF", "yusuf.vance", "9,876", "9876"} {
		assert.NotContains(t, string(sent), never, "consent withdrawn, in the Bin, or a salary")
	}
	for _, ex := range examples {
		require.NotNil(t, ex.Right.Phone)
		assert.True(t, strings.HasPrefix(*ex.Right.Phone, "+6012111000"), "the number the candidate holds now: the mobile")
		assert.Nil(t, ex.Right.WorkPass, "no work authorization set")
	}

	fit := answerFitJob(t, a, conn, queued.Run, true)
	require.NotNil(t, fit.Rows.Phone)
	assert.Len(t, *fit.Rows.Phone, 6, "every batch's rows, in one fit")
	assert.Equal(t, "features@1", fit.Features)

	state, err := app.CVLearnState(ctx, admin, queued.Run)
	require.NoError(t, err)
	require.True(t, state.Finished)
	require.NotZero(t, state.Version)
	assert.True(t, state.Active, "3 corrections, the minimum, and better than the fixed rules")
	assert.Equal(t, []documents.LearnedField{
		{Field: "email", Examples: 3, HeldOut: 1, LearnedRight: 1, FixedRight: 1},
		{Field: "phone", Examples: 3, HeldOut: 1, LearnedRight: 1, Use: true},
	}, state.Fields)

	// Kept for the whole server: numbers only; the table refuses text.
	var fields string
	require.NoError(t, admin.QueryRow(ctx, `SELECT fields::text FROM cv_reader_model WHERE version = $1`, state.Version).Scan(&fields))
	for _, never := range []string{"Aiman", "AIMAN", "aiman", "Bella", "Chong", "2111", "Kuala", "Maju"} {
		assert.NotContains(t, fields, never)
	}
	var audited int
	require.NoError(t, admin.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE action = 'document.cv_reader_learned' AND entity_id = $1`,
		"learned@"+strconv.Itoa(state.Version)).Scan(&audited))
	assert.Equal(t, 1, audited, "kept in the audit log")
	var batchesLeft int
	require.NoError(t, admin.QueryRow(ctx, `SELECT count(*) FROM cv_reader_batch WHERE run_id = $1`, queued.Run).Scan(&batchesLeft))
	assert.Zero(t, batchesLeft, "a run's numbers go once its weights are kept")
	_, err = admin.Exec(ctx, `INSERT INTO cv_reader_model (version, run_id, features, fields, examples, corrections, min_corrections, active)
		VALUES (999999, $1, 'features@1', '{"phone": {"weights": [1], "bias": 0, "note": "AIMAN ROSLI"}}', 1, 1, 1, false)`, queued.Run)
	require.Error(t, err, "a string in the weights")
	// A key is text too: only the names the numbers are kept under.
	_, err = admin.Exec(ctx, `INSERT INTO cv_reader_model (version, run_id, features, fields, examples, corrections, min_corrections, active)
		VALUES (999998, $1, 'features@1', '{"phone": {"weights": [1], "bias": 0, "AIMAN ROSLI +60 12-111 0001": 1}}', 1, 1, 1, false)`, queued.Run)
	require.ErrorContains(t, err, "cv_reader_model_fields_keys", "a name in a key of the weights")
	_, err = admin.Exec(ctx, `INSERT INTO cv_reader_batch (run_id, batch, features, rows)
		VALUES ($1, 99, 'features@1', '{"phone": [{"group": 0, "label": true, "fixed": true, "features": [1], "aiman.rosli@example.com": 1}]}')`, queued.Run)
	require.ErrorContains(t, err, "cv_reader_batch_rows_keys", "an email in a key of a batch's numbers")
	_, err = admin.Exec(ctx, `INSERT INTO cv_reader_batch (run_id, batch, features, rows) VALUES ($1, 98, 'features@1', '{"AIMAN ROSLI": 1}')`, queued.Run)
	require.ErrorContains(t, err, "cv_reader_batch_rows_keys", "a name as a batch's field")

	// The next reading, in either company, brings the weights in use (the phone's only).
	c := a.createCandidate(tokenTwo, map[string]any{"firstName": "Dina"})
	res = a.upload("/v1/candidates/"+c.Id+"/documents", tokenTwo, "original", "dina-cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, bella.cv()))
	parse := claimAIJobFor(t, conn, doc.Id)
	var asked api.DocumentParseCvJob
	require.NoError(t, json.Unmarshal(parse.Payload, &asked))
	require.NotNil(t, asked.Learned, "the learned scorer travels with the reading")
	assert.Equal(t, state.Version, asked.Learned.Version)
	assert.Equal(t, "features@1", asked.Learned.Features)
	require.NotNil(t, asked.Learned.Fields.Phone)
	assert.Equal(t, []float32{0.5, -1.25, 2}, asked.Learned.Fields.Phone.Weights)
	assert.Nil(t, asked.Learned.Fields.Email, "weights no better than the fixed rules stay out")

	// Read with them: the reader says so, the reading is not outdated, and
	// the AI checks it saved are counted in Settings › System.
	read := bella.profile()
	read.Parser = documents.CVReader + "+learned@" + strconv.Itoa(state.Version)
	read.Phone = sourced(bella.mobile, bella.mobile)
	read.ReadTwoWays = nil
	sure, unsure := float32(0.97), float32(0.4)
	read.Confidence = &api.CvReadingConfidence{Phone: &sure, Nationality: &unsure}
	saved := 2
	answerAIJob(t, a, conn, parse, api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
		DocumentId: doc.Id, Profile: nullable.NewNullableWithValue(read), ErrorMessage: nullable.NewNullNullable[string](), AiChecksSaved: &saved,
	})
	got := getDocument(t, a, tokenTwo, doc.Id)
	assert.False(t, got.ReadOutdated != nil && *got.ReadOutdated, "a learned version reads no CV again by itself")
	kept := got.ParsedProfile.MustGet()
	assert.Equal(t, bella.mobile, kept.Phone.MustGet().Value)
	require.NotNil(t, kept.Confidence)
	assert.Equal(t, &sure, kept.Confidence.Phone)
	assert.Nil(t, kept.Confidence.Nationality, "no nationality kept: no confidence for one")
	res = a.request(http.MethodGet, "/v1/cv-reading-corrections", two.Users[api.RoleOwner].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var settings api.CvReadingCorrections
	res.JSON(&settings)
	require.NotNil(t, settings.Learned)
	assert.Equal(t, "learned@"+strconv.Itoa(state.Version), settings.Learned.Version.MustGet())
	assert.True(t, settings.Learned.Active)
	assert.Equal(t, 3, settings.Learned.Corrections)
	assert.Equal(t, 3, settings.Learned.Minimum)
	assert.Equal(t, 2, settings.Learned.AiChecksSaved, "this company's")
	res = a.request(http.MethodGet, "/v1/cv-reading-corrections", one.Users[api.RoleOwner].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	settings = api.CvReadingCorrections{}
	res.JSON(&settings)
	assert.Zero(t, settings.Learned.AiChecksSaved, "the other company's readings saved none")

	// hp cv-recheck reads with them too.
	batch, n, err := app.QueueCVRecheck(ctx, admin, one.ID)
	require.NoError(t, err)
	require.Positive(t, n)
	recheck := claimAIJobWhere(t, conn, "batchId", batch)
	var again api.DocumentRecheckCvJob
	require.NoError(t, json.Unmarshal(recheck.Payload, &again))
	require.NotNil(t, again.Learned)
	assert.Equal(t, state.Version, again.Learned.Version)
	_, err = admin.Exec(ctx, `UPDATE job SET status = 'done' WHERE queue = 'ai' AND payload->>'batchId' = $1`, batch)
	require.NoError(t, err)

	// A newer fit trained on fewer corrections than readings need is kept,
	// not used: readings go back to the rules alone.
	queued, err = app.QueueCVLearning(ctx, admin, app.CVLearnOptions{By: documents.LearnByHand, MinCorrections: 50, Companies: []string{one.ID, two.ID}})
	require.NoError(t, err)
	answerFeatureJobs(t, a, conn, queued.Run, queued.Batches)
	answerFitJob(t, a, conn, queued.Run, true)
	state, err = app.CVLearnState(ctx, admin, queued.Run)
	require.NoError(t, err)
	assert.True(t, state.Finished)
	assert.False(t, state.Active, "3 corrections of the 50 needed")
	assertReadsWithoutLearned(t, a, conn, tokenOne)

	// And one no better than the fixed rules on the CVs held out.
	queued, err = app.QueueCVLearning(ctx, admin, app.CVLearnOptions{By: documents.LearnByHand, MinCorrections: 3, Companies: []string{one.ID, two.ID}})
	require.NoError(t, err)
	answerFeatureJobs(t, a, conn, queued.Run, queued.Batches)
	answerFitJob(t, a, conn, queued.Run, false)
	state, err = app.CVLearnState(ctx, admin, queued.Run)
	require.NoError(t, err)
	assert.False(t, state.Active, "no better than the fixed rules")
	assertReadsWithoutLearned(t, a, conn, tokenOne)
}

// assertReadsWithoutLearned: a new CV's reading brings no learned scorer.
func assertReadsWithoutLearned(t *testing.T, a *testApp, conn *pgx.Conn, token string) {
	t.Helper()
	assert.Nil(t, newReadingAsked(t, a, conn, token).Learned, "the rules alone")
}

// newReadingAsked is what a new CV's reading asks the AI worker (its job then set aside).
func newReadingAsked(t *testing.T, a *testApp, conn *pgx.Conn, token string) api.DocumentParseCvJob {
	t.Helper()
	c := a.createCandidate(token, map[string]any{"firstName": "Eko"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "eko-cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, chong.cv()))
	parse := claimAIJobFor(t, conn, doc.Id)
	var asked api.DocumentParseCvJob
	require.NoError(t, json.Unmarshal(parse.Payload, &asked))
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE job SET status = 'done' WHERE id = $1`, parse.ID)
	require.NoError(t, err)
	return asked
}

// A learned field whose weights the contract refuses (none, or a "sure"
// chance past 2) is read by the rules alone: sent, every CV reading's job
// would be refused and no CV read. Not parallel: the scorer is the whole
// server's.
func TestMalformedLearnedWeightsAreReadByTheRulesAlone(t *testing.T) {
	ctx := context.Background()
	admin := testutil.Current.Admin
	t.Cleanup(func() { _, _ = admin.Exec(ctx, `DELETE FROM cv_reader_model`) })
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	conn := aiConnFor(t)
	keep := func(fields string) {
		t.Helper()
		_, err := admin.Exec(ctx, `INSERT INTO cv_reader_model (version, run_id, features, fields, examples, corrections, min_corrections, active)
			SELECT coalesce(max(version), 0) + 1, 'MadeUpRun0001', 'features@1', $1, 300, 300, 200, true FROM cv_reader_model`, fields)
		require.NoError(t, err)
	}
	fit := func(weights string, sureFrom float64) string {
		return `{"weights": ` + weights + `, "bias": 0, "sureFrom": ` + strconv.FormatFloat(sureFrom, 'f', -1, 64) +
			`, "examples": 300, "heldOut": 60, "learnedRight": 55, "fixedRight": 40, "use": true}`
	}

	keep(`{"phone": ` + fit(`[]`, 0.9) + `, "email": ` + fit(`[0.5, -1]`, 0.9) + `, "fullName": ` + fit(`[1]`, 7) + `}`)
	asked := newReadingAsked(t, a, conn, token)
	require.NotNil(t, asked.Learned, "the email's weights are fine")
	assert.Nil(t, asked.Learned.Fields.Phone, "no weights")
	assert.Nil(t, asked.Learned.Fields.FullName, "sure from a chance of 7")
	require.NotNil(t, asked.Learned.Fields.Email)
	assert.Equal(t, []float32{0.5, -1}, asked.Learned.Fields.Email.Weights)

	keep(`{"phone": ` + fit(`null`, 0.9) + `}`)
	assert.Nil(t, newReadingAsked(t, a, conn, token).Learned, "none readable: the rules alone")
}

// The weekly run waits for the server to have enough corrections (every
// company's): with a handful, none starts.
func TestTheWeeklyTrainingWaitsForEnoughCorrections(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	correctedCV(t, a, tenant.Users[api.RoleRecruiter].Token, aiman)
	queued, err := app.QueueCVLearning(ctx, testutil.Current.Admin, app.CVLearnOptions{By: documents.LearnWeekly, Companies: []string{tenant.ID}})
	require.NoError(t, err)
	assert.Empty(t, queued.Run, "1 correction of the 200 needed")
}

// A candidate with two corrected CVs is learned from once, by their newest:
// the values they hold now are its, and the other (often much the same),
// held out, would check the scorer on what it was trained on.
func TestATrainingRunLearnsFromEachCandidatesNewestCVOnly(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	conn := aiConnFor(t)
	c := correctedCV(t, a, token, bella)
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "bella-cv-2026.pdf", pdfWith("Bella Tan 2026"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var newer api.Document
	res.JSON(&newer)
	readNewCV(t, a, conn, newer.Id, bella.cv(), bella.profile())
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO cv_reading_correction (tenant_id, document_id, candidate_id, field, kind, reader)
		VALUES ($1, $2, $3, 'phone', 'corrected', $4)`, tenant.ID, newer.Id, c.Id, documents.CVReader)
	require.NoError(t, err)

	queued, err := app.QueueCVLearning(ctx, testutil.Current.Admin, app.CVLearnOptions{By: documents.LearnByHand, MinCorrections: 1, Companies: []string{tenant.ID}})
	require.NoError(t, err)
	assert.Equal(t, 1, queued.CVs, "one candidate, two corrected CVs")
	job := claimAIJobWhere(t, conn, "runId", queued.Run)
	var asked api.CvReaderFeaturesJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.Len(t, asked.Examples, 1)
	require.NotNil(t, asked.Examples[0].FileName)
	assert.Equal(t, "bella-cv-2026.pdf", *asked.Examples[0].FileName, "the newest")
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET status = 'done' WHERE id = $1`, job.ID)
	require.NoError(t, err)
}

// hp cv-accuracy: per field, how often the reading says what the candidate
// holds now, and of the fields read two ways, how often the AI's was kept.
func TestCVAccuracyCountsHowOftenReadingsAreRight(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	correctedCV(t, a, token, aiman)
	c := correctedCV(t, a, token, bella)
	res := a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{"version": c.Version, "phone": bella.home})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body) // Bella's home number after all: the rules were right

	report, err := app.CVAccuracy(ctx, testutil.Current.Admin, tenant.ID)
	require.NoError(t, err)
	assert.Equal(t, 2, report.CVs)
	byField := map[string]documents.AccuracyField{}
	for _, f := range report.Fields {
		byField[f.Field] = f
	}
	assert.Equal(t, documents.AccuracyField{Field: "phone", Checked: 2, Right: 1, TwoWays: 2, OtherChosen: 1}, byField["phone"])
	assert.Equal(t, documents.AccuracyField{Field: "name", Checked: 2, Right: 2}, byField["name"])
	assert.Equal(t, documents.AccuracyField{Field: "email", Checked: 2, Right: 2}, byField["email"])
	assert.NotContains(t, byField, "workPass", "read before readers said")
	require.Len(t, report.Readers, 1)
	assert.Equal(t, documents.CVReader, report.Readers[0].Reader)
	assert.Equal(t, 1, report.Readers[0].Checked-report.Readers[0].Right, "one phone read wrong, all else right")
}
