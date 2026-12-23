package app_test

// Bola reads a client's benefits (1.249.0): pasted text or a dropped file is
// queued for the AI with the agency's template; what it read is kept for the
// recruiter who asked (the database shows it to no one else) and is never
// saved to the benefits by itself.

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const pastedBenefits = "Northwind Trading benefits\nAnnual leave: 18 days (Executive), 21 days (Manager)\n" +
	"Medical: RM 2,000 a year, family included\nDental covered. Company laptop.\nBackground check before the offer."

// readBenefits posts pasted text (or a file when name is given) for Bola to read.
func (a *testApp) readBenefits(token, companyID, text, name string, file []byte) *response {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	if name == "" {
		require.NoError(a.t, w.WriteField("text", text))
	} else {
		part, err := w.CreateFormFile("file", name)
		require.NoError(a.t, err)
		_, err = part.Write(file)
		require.NoError(a.t, err)
	}
	require.NoError(a.t, w.Close())
	return a.request(http.MethodPost, "/v1/companies/"+companyID+"/benefits/readings", token, &buf, "Content-Type", w.FormDataContentType())
}

func TestBolaReadsAClientsBenefitsForTheRecruiterWhoAsked(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	conn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer, api.RoleOwner)
	recruiter, viewer, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleViewer].Token, tenant.Users[api.RoleOwner].Token
	company := a.createCompany(recruiter, map[string]any{"name": "Northwind Trading Sdn Bhd"})

	res := a.readBenefits(recruiter, company.Id, pastedBenefits, "", nil)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var reading api.CompanyBenefitsReading
	res.JSON(&reading)
	assert.Equal(t, api.CompanyBenefitsReadingStatusReading, reading.Status)
	assert.Equal(t, api.CompanyBenefitsReadingSourceText, reading.Source)
	assert.Equal(t, 18, reading.Items, "11 benefits and 7 pre-offer steps in Hyppies' template")

	job := claimAIJobWhere(t, conn, "readingId", reading.Id)
	require.Equal(t, string(api.JobKindCompanyReadBenefits), job.Kind)
	var asked api.CompanyReadBenefitsJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Equal(t, "Northwind Trading Sdn Bhd", asked.CompanyName)
	assert.Equal(t, "text/plain", asked.ContentType)
	assert.Len(t, asked.Benefits, 11)
	assert.Len(t, asked.PreOffer, 7)
	assert.Equal(t, "annual_leave", asked.Benefits[0].Key)
	assert.NotContains(t, string(job.Payload), "RM 2,000", "the text goes as a file to download, not in the job")
	pasted := a.request(http.MethodGet, asked.DownloadUrl, "", nil)
	require.Equal(t, http.StatusOK, pasted.Status, "the AI worker downloads the pasted text")
	assert.Equal(t, pastedBenefits, string(pasted.Body))

	yes := true
	answerAIJob(t, a, conn, job, api.JobKindCompanyBenefitsRead, api.CompanyBenefitsReadJob{
		ReadingId: reading.Id, Status: api.CompanyBenefitsReadJobStatusDone, Error: nullable.NewNullNullable[string](),
		Grades: []string{"Executive", "Manager"},
		Benefits: []api.CompanyBenefitFound{
			{Key: "annual_leave", ByGrade: &[]api.CompanyBenefitGrade{{Grade: "Executive", Value: "18 days"}, {Grade: "Manager", Value: "21 days"}}},
			{Key: "medical", Value: nullable.NewNullableWithValue("RM 2,000 a year"), Remarks: nullable.NewNullableWithValue("Family included")},
			{Key: "not_in_the_template", Value: nullable.NewNullableWithValue("dropped by Go too")},
		},
		PreOffer:   []api.CompanyPreOfferFound{{Key: "background_check", Applies: nullable.NewNullableWithValue(yes)}},
		NotPlaced:  []string{"Company laptop"},
		CheckThese: &[]string{"RM 500 in \u201cDental RM 500 a year\u201d", "  "},
		Model:      nullable.NewNullableWithValue("fake-model"), InputTokens: 900, OutputTokens: 100,
	})

	path := "/v1/companies/" + company.Id + "/benefits/readings/" + reading.Id
	var got api.CompanyBenefitsReading
	res = a.request(http.MethodGet, path, recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	assert.Equal(t, api.CompanyBenefitsReadingStatusDone, got.Status)
	assert.Equal(t, 3, got.Found)
	assert.Equal(t, []string{"Executive", "Manager"}, got.Grades)
	require.Len(t, got.Benefits, 2, "only the template's items")
	assert.Equal(t, "RM 2,000 a year", got.Benefits[1].Value.MustGet())
	assert.Equal(t, []string{"Company laptop"}, got.NotPlaced)
	assert.Equal(t, []string{"RM 500 in \u201cDental RM 500 a year\u201d"}, got.CheckThese, "what the reader's own check found, for the recruiter")

	var benefits api.CompanyBenefits
	a.request(http.MethodGet, "/v1/companies/"+company.Id+"/benefits", recruiter, nil).JSON(&benefits)
	assert.Zero(t, benefits.Version, "never saved by itself: the recruiter reviews it first")

	t.Run("it is the asker's alone, as the database keeps it", func(t *testing.T) {
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, path, owner, nil).Status, "not even the owner")
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, path, viewer, nil).Status)
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM company_benefit_reading WHERE id = $1 AND storage_key IS NULL`, reading.Id).Scan(&n))
		assert.Equal(t, 1, n, "the text read goes once read")
	})

	t.Run("it counts as Bola's AI use and is audited without the text", func(t *testing.T) {
		var status api.AssistantStatus
		a.request(http.MethodGet, "/v1/assistant", recruiter, nil).JSON(&status)
		assert.EqualValues(t, 1000, status.UsedTokens)
		var changes string
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'company.benefits_read'`, tenant.ID).Scan(&changes))
		assert.Contains(t, changes, reading.Id)
		assert.NotContains(t, changes, "RM 2,000")
		assert.NotContains(t, changes, "Annual leave")
	})

	t.Run("reading needs companies:read and Bola (assistant:use): a viewer may not spend Bola's allowance", func(t *testing.T) {
		res := a.readBenefits(viewer, company.Id, pastedBenefits, "", nil)
		assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
		var waiting int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'company.read_benefits' AND status = 'pending'`, tenant.ID).Scan(&waiting))
		assert.Zero(t, waiting, "nothing queued for the viewer")
		hr := testutil.Current.NewTenant(t, api.RoleHiringManager).Users[api.RoleHiringManager].Token
		assert.Equal(t, http.StatusNotFound, a.readBenefits(hr, company.Id, pastedBenefits, "", nil).Status, "another agency's company")
		assert.Equal(t, http.StatusUnauthorized, a.readBenefits("", company.Id, pastedBenefits, "", nil).Status)
	})

	t.Run("a dropped file is read; one it cannot read is a clear message", func(t *testing.T) {
		res := a.readBenefits(recruiter, company.Id, "", "Northwind benefits.pdf", minimalPDF)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var r api.CompanyBenefitsReading
		res.JSON(&r)
		assert.Equal(t, "Northwind benefits.pdf", r.FileName.MustGet())
		job := claimAIJobWhere(t, conn, "readingId", r.Id)
		var asked api.CompanyReadBenefitsJob
		require.NoError(t, json.Unmarshal(job.Payload, &asked))
		assert.Equal(t, "application/pdf", asked.ContentType)
		answerAIJob(t, a, conn, job, api.JobKindCompanyBenefitsRead, api.CompanyBenefitsReadJob{
			ReadingId: r.Id, Status: api.CompanyBenefitsReadJobStatusFailed, Error: nullable.NewNullableWithValue("There is no text in this file that Bola can read."),
			Grades: []string{}, Benefits: []api.CompanyBenefitFound{}, PreOffer: []api.CompanyPreOfferFound{}, NotPlaced: []string{},
			Model: nullable.NewNullNullable[string](),
		})
		var failed api.CompanyBenefitsReading
		a.request(http.MethodGet, "/v1/companies/"+company.Id+"/benefits/readings/"+r.Id, recruiter, nil).JSON(&failed)
		assert.Equal(t, api.CompanyBenefitsReadingStatusFailed, failed.Status)
		assert.Equal(t, []string{}, failed.CheckThese, "nothing to check: a list, never null")
		assert.Equal(t, "There is no text in this file that Bola can read.", failed.Error.MustGet())

		res = a.readBenefits(recruiter, company.Id, "", "song.mp3", []byte("ID3 not a document"))
		assert.Equal(t, http.StatusUnprocessableEntity, res.Status)
		assert.Equal(t, api.ErrorCodeCOMPANYBENEFITSUNREADABLE, res.Error().Error.Code)
		res = a.readBenefits(recruiter, company.Id, "   ", "", nil)
		assert.Equal(t, api.ErrorCodeCOMPANYBENEFITSUNREADABLE, res.Error().Error.Code)
	})

	t.Run("a reading whose job dies ends failed, its file gone, not read for ever", func(t *testing.T) {
		res := a.readBenefits(recruiter, company.Id, pastedBenefits, "", nil)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var r api.CompanyBenefitsReading
		res.JSON(&r)
		failAIJob(t, conn, claimAIJobWhere(t, conn, "readingId", r.Id), true, "RuntimeError: killed")
		runCoreJobsUntilIdle(t, a, tenant.ID)
		var died api.CompanyBenefitsReading
		a.request(http.MethodGet, "/v1/companies/"+company.Id+"/benefits/readings/"+r.Id, recruiter, nil).JSON(&died)
		assert.Equal(t, api.CompanyBenefitsReadingStatusFailed, died.Status)
		assert.Equal(t, "Bola could not read these benefits: the reading stopped before it finished. Try again.", died.Error.MustGet())
		var kept bool
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT storage_key IS NOT NULL OR input_tokens + output_tokens > 0 FROM company_benefit_reading WHERE id = $1`, r.Id).Scan(&kept))
		assert.False(t, kept, "its file gone, no tokens counted")
	})

	t.Run("with the allowance used up, it says so", func(t *testing.T) {
		usedEarlier(t, tenant.ID, "assistant", "ask_earlier", 4000, 1000, time.Now())
		res := a.readBenefits(recruiter, company.Id, pastedBenefits, "", nil)
		assert.Equal(t, http.StatusTooManyRequests, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCOMPANYBENEFITSAILIMIT, res.Error().Error.Code)
	})
}

func TestBolaCannotReadBenefitsWithTheAIOff(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	res := a.readBenefits(token, company.Id, pastedBenefits, "", nil)
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCOMPANYBENEFITSAIOFF, res.Error().Error.Code)
	assert.Equal(t, "Bola reads benefits with the AI, and the AI is off: no AI provider is set up.", res.Error().Error.Message)
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM company_benefit_reading WHERE company_id = $1`, company.Id).Scan(&n))
	assert.Zero(t, n, "nothing kept, nothing queued")
}
