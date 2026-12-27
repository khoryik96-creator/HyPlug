package app_test

// Bola reads a client's terms of business (1.270.0): a dropped file or pasted
// text is queued for the AI; what it read is kept for the recruiter who asked
// (the database shows it to no one else) and is never saved to the terms by
// itself.

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const pastedTerms = "Terms of business\nUp to RM60,000: 18%\nAbove RM60,000: 20%\nGuarantee: 3 months\nPayment: 30 days\nSigned 3 March 2026"

// readTerms posts pasted text (or a file when name is given) for Bola to read.
func (a *testApp) readTerms(token, companyID, text, name string, file []byte) *response {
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
	return a.request(http.MethodPost, "/v1/companies/"+companyID+"/terms/readings", token, &buf, "Content-Type", w.FormDataContentType())
}

func amountOf(v string) nullable.Nullable[api.DecimalAmount] {
	return nullable.NewNullableWithValue(v)
}

func TestBolaReadsAClientsTermsForTheRecruiterWhoAsked(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	conn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer, api.RoleOwner)
	recruiter, viewer, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleViewer].Token, tenant.Users[api.RoleOwner].Token
	company := a.createCompany(recruiter, map[string]any{"name": "Northwind Trading Sdn Bhd"})

	res := a.readTerms(recruiter, company.Id, pastedTerms, "", nil)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var reading api.CompanyTermsReading
	res.JSON(&reading)
	assert.Equal(t, api.CompanyTermsReadingStatusReading, reading.Status)
	assert.Equal(t, api.CompanyTermsReadingSourceText, reading.Source)
	assert.Equal(t, []api.CompanyTermsTier{}, reading.Tiers)

	job := claimAIJobWhere(t, conn, "readingId", reading.Id)
	require.Equal(t, string(api.JobKindCompanyReadTerms), job.Kind)
	var asked api.CompanyReadTermsJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Equal(t, "Northwind Trading Sdn Bhd", asked.CompanyName)
	assert.Equal(t, "text/plain", asked.ContentType)
	assert.NotContains(t, string(job.Payload), "18%", "the text goes as a file to download, not in the job")
	pasted := a.request(http.MethodGet, asked.DownloadUrl, "", nil)
	require.Equal(t, http.StatusOK, pasted.Status, "the AI worker downloads the pasted text")
	assert.Equal(t, pastedTerms, string(pasted.Body))

	days := nullable.NewNullableWithValue(90)
	pay := nullable.NewNullableWithValue(30)
	none := nullable.NewNullNullable[api.DecimalAmount]()
	noWords := nullable.NewNullNullable[string]()
	answerAIJob(t, a, conn, job, api.JobKindCompanyTermsRead, api.CompanyTermsReadJob{
		ReadingId: reading.Id, Status: api.CompanyTermsReadJobStatusDone, Error: nullable.NewNullNullable[string](),
		Tiers: []api.CompanyTermsTier{
			{SalaryFrom: none, SalaryBelow: amountOf("60001"), FeePercent: amountOf("18"), GuaranteeDays: days, PaymentTermsDays: pay, Remarks: noWords},
			{SalaryFrom: amountOf("60001"), SalaryBelow: none, FeePercent: amountOf("20"), GuaranteeDays: days, PaymentTermsDays: pay, Remarks: noWords},
			{SalaryFrom: none, SalaryBelow: none, FeePercent: amountOf("250"), GuaranteeDays: nullable.NewNullNullable[int](), PaymentTermsDays: nullable.NewNullNullable[int](), Remarks: noWords},
		},
		SalaryCurrency: nullable.NewNullableWithValue("MYR"), SignedOn: nullable.NewNullableWithValue(openapi_types.Date{Time: time.Date(2026, 3, 3, 0, 0, 0, 0, time.UTC)}),
		Notes: nullable.NewNullableWithValue("One free replacement"), CheckThese: []string{"8% in “SST 8%” is in none of what was read", " "},
		Model: nullable.NewNullableWithValue("fake-model"), InputTokens: 900, OutputTokens: 100,
	})

	path := "/v1/companies/" + company.Id + "/terms/readings/" + reading.Id
	res = a.request(http.MethodGet, path, recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CompanyTermsReading
	res.JSON(&got)
	assert.Equal(t, api.CompanyTermsReadingStatusDone, got.Status)
	require.Len(t, got.Tiers, 2, "a rate with nothing the form takes is dropped")
	assert.Equal(t, "20", got.Tiers[1].FeePercent.MustGet())
	assert.Equal(t, 90, got.Tiers[0].GuaranteeDays.MustGet())
	assert.Equal(t, "MYR", got.SalaryCurrency.MustGet())
	assert.Equal(t, "2026-03-03", got.SignedOn.MustGet().String())
	assert.Equal(t, "One free replacement", got.Notes.MustGet())
	assert.Equal(t, []string{"8% in “SST 8%” is in none of what was read"}, got.CheckThese)

	var terms api.CompanyTerms
	a.request(http.MethodGet, "/v1/companies/"+company.Id+"/terms", recruiter, nil).JSON(&terms)
	assert.Zero(t, terms.Version, "never saved by itself: the recruiter reviews it first")
	saved := a.request(http.MethodPut, "/v1/companies/"+company.Id+"/terms", recruiter, map[string]any{
		"version": 0, "tiers": got.Tiers, "salaryCurrency": "MYR", "signedOn": got.SignedOn, "notes": got.Notes,
	})
	assert.Equal(t, http.StatusOK, saved.Status, "what was read saves as it is: %s", saved.Body)

	t.Run("it is the asker's alone, as the database keeps it", func(t *testing.T) {
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, path, owner, nil).Status, "not even the owner")
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, path, viewer, nil).Status)
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM company_terms_reading WHERE id = $1 AND storage_key IS NULL`, reading.Id).Scan(&n))
		assert.Equal(t, 1, n, "the text read goes once read")
	})

	t.Run("it counts as Bola's AI use and is audited without the fees", func(t *testing.T) {
		var status api.AssistantStatus
		a.request(http.MethodGet, "/v1/assistant", recruiter, nil).JSON(&status)
		assert.EqualValues(t, 1000, status.UsedTokens)
		var changes string
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'company.terms_read'`, tenant.ID).Scan(&changes))
		assert.Contains(t, changes, reading.Id)
		assert.NotContains(t, strings.ReplaceAll(changes, reading.Id, ""), "18", "an id may hold any digits")
	})

	t.Run("reading needs companies:read and Bola (assistant:use)", func(t *testing.T) {
		assert.Equal(t, http.StatusForbidden, a.readTerms(viewer, company.Id, pastedTerms, "", nil).Status)
		var waiting int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'company.read_terms' AND status = 'pending'`, tenant.ID).Scan(&waiting))
		assert.Zero(t, waiting, "nothing queued for the viewer")
		other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
		assert.Equal(t, http.StatusNotFound, a.readTerms(other, company.Id, pastedTerms, "", nil).Status, "another agency's company")
		assert.Equal(t, http.StatusUnauthorized, a.readTerms("", company.Id, pastedTerms, "", nil).Status)
	})

	t.Run("a dropped file is read, held in the allowance while it waits; one it cannot read is a clear message", func(t *testing.T) {
		res := a.readTerms(recruiter, company.Id, "", "Signed terms.pdf", minimalPDF)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var r api.CompanyTermsReading
		res.JSON(&r)
		assert.Equal(t, "Signed terms.pdf", r.FileName.MustGet())
		var held int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT job_ai_inflight(ARRAY['company.read_terms']) FROM (SELECT set_config('app.tenant_id', $1, true)) x`, tenant.ID).Scan(&held))
		assert.Equal(t, 1, held, "it holds part of the AI allowance until it is read")
		job := claimAIJobWhere(t, conn, "readingId", r.Id)
		answerAIJob(t, a, conn, job, api.JobKindCompanyTermsRead, api.CompanyTermsReadJob{
			ReadingId: r.Id, Status: api.CompanyTermsReadJobStatusFailed, Error: nullable.NewNullableWithValue("There is no text in this file that Bola can read."),
			Tiers: []api.CompanyTermsTier{}, SalaryCurrency: nullable.NewNullNullable[string](), SignedOn: nullable.NewNullNullable[openapi_types.Date](),
			Notes: nullable.NewNullNullable[string](), CheckThese: []string{}, Model: nullable.NewNullNullable[string](),
		})
		var failed api.CompanyTermsReading
		a.request(http.MethodGet, "/v1/companies/"+company.Id+"/terms/readings/"+r.Id, recruiter, nil).JSON(&failed)
		assert.Equal(t, api.CompanyTermsReadingStatusFailed, failed.Status)
		assert.Equal(t, "There is no text in this file that Bola can read.", failed.Error.MustGet())
		assert.Equal(t, []string{}, failed.CheckThese)

		res = a.readTerms(recruiter, company.Id, "", "song.mp3", []byte("ID3 not a document"))
		assert.Equal(t, http.StatusUnprocessableEntity, res.Status)
		assert.Equal(t, api.ErrorCodeCOMPANYTERMSUNREADABLE, res.Error().Error.Code)
		res = a.readTerms(recruiter, company.Id, "   ", "", nil)
		assert.Equal(t, api.ErrorCodeCOMPANYTERMSUNREADABLE, res.Error().Error.Code)
		assert.Equal(t, "There is no text to read: paste the client's terms of business.", res.Error().Error.Message)
	})

	t.Run("a reading whose job dies ends failed, its file gone", func(t *testing.T) {
		res := a.readTerms(recruiter, company.Id, pastedTerms, "", nil)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var r api.CompanyTermsReading
		res.JSON(&r)
		failAIJob(t, conn, claimAIJobWhere(t, conn, "readingId", r.Id), true, "RuntimeError: killed")
		runCoreJobsUntilIdle(t, a, tenant.ID)
		var died api.CompanyTermsReading
		a.request(http.MethodGet, "/v1/companies/"+company.Id+"/terms/readings/"+r.Id, recruiter, nil).JSON(&died)
		assert.Equal(t, api.CompanyTermsReadingStatusFailed, died.Status)
		assert.Equal(t, "Bola could not read these terms: the reading stopped before it finished. Try again.", died.Error.MustGet())
	})

	t.Run("with the allowance used up, it says so", func(t *testing.T) {
		usedEarlier(t, tenant.ID, "assistant", "ask_earlier", 4000, 1000, time.Now())
		res := a.readTerms(recruiter, company.Id, pastedTerms, "", nil)
		assert.Equal(t, http.StatusTooManyRequests, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCOMPANYTERMSAILIMIT, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, "cannot read these terms now")
	})
}

func TestBolaCannotReadTermsWithTheAIOff(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	res := a.readTerms(token, company.Id, pastedTerms, "", nil)
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCOMPANYTERMSAIOFF, res.Error().Error.Code)
	assert.Equal(t, "Bola reads terms of business with the AI, and the AI is off: no AI provider is set up.", res.Error().Error.Message)
}
