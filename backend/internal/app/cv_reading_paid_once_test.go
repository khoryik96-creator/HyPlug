package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Reading the same CV text again (a newer reader) pays the AI nothing more:
// the AI's answers for that text go back to the reader, and fit scores made
// from the same CV text are not asked again. Another text is read, and
// scored, anew.
func TestTheSameCVTextIsNeverPaidForTwice(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, matchingOn)
	conn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Maju Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Auditor", "description": "- At least 3 years in audit"})
	c := a.createCandidate(token, map[string]any{"firstName": "Farid"})
	appl := a.addToJob(token, job.Id, c.Id)
	scores := func() int {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM job_match WHERE application_id = $1`, appl.Id).Scan(&n))
		return n
	}
	// readDetails plays the AI worker reading the CV's details: it says what it was given back.
	answers := []api.AiAnswer{{Key: strings.Repeat("a1", 32), Text: `{"jobs": [{"company": "KPMG", "title": "Auditor"}]}`}}
	readDetails := func(documentID string, tokens int) *[]api.AiAnswer {
		t.Helper()
		claimed := claimAIJobFor(t, conn, documentID)
		require.Equal(t, string(api.JobKindDocumentParseCv), claimed.Kind)
		var asked api.DocumentParseCvJob
		require.NoError(t, json.Unmarshal(claimed.Payload, &asked))
		require.NotNil(t, asked.UseAi)
		assert.True(t, *asked.UseAi, "the AI is on, with allowance left")
		profile := cvProfile("Kuala Lumpur", cvJob("Auditor", "KPMG", "2018 - Present", "2018", true))
		answerAIJob(t, a, conn, claimed, api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
			DocumentId: documentID, Profile: nullable.NewNullableWithValue(profile), ErrorMessage: nullable.NewNullNullable[string](),
			AiTokens: &tokens, AiAnswers: &answers,
		})
		return asked.AiAnswers
	}

	const text = "FARID HASSAN\nKuala Lumpur\nAuditor | KPMG | 2018 - Present\nIFRS\n"
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, text))
	assert.Nil(t, readDetails(doc.Id, 900), "read for the first time: nothing to give back")
	scored := a.matches(token, "applicationId="+appl.Id).Items
	require.Len(t, scored, 1, "scored once the CV is read")
	aiScores(t, a, conn, scored[0].Id, scoredWith(claim("At least 3 years in audit", api.MatchVerdictMet, "Auditor | KPMG | 2018 - Present")))
	require.Equal(t, 1, scores())

	// Read again (a newer reader): the same text comes out of the file.
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc.Id+"/parse", token, nil).Status)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, text))
	gaveBack := readDetails(doc.Id, 0)
	require.NotNil(t, gaveBack, "the AI's answers for this very text go back to the reader")
	assert.Equal(t, answers, *gaveBack)
	assert.Equal(t, 1, scores(), "the same CV text: its fit score is not asked (or paid for) again")
	assert.Equal(t, api.MatchStatusDone, a.matches(token, "applicationId="+appl.Id).Items[0].Status)

	// Another text (the file changed what it says): read and scored anew.
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc.Id+"/parse", token, nil).Status)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, text+"Audit senior, 6 years\n"))
	assert.Equal(t, 2, scores(), "another CV text is scored again")
	claimed := claimAIJobFor(t, conn, doc.Id)
	var asked api.DocumentParseCvJob
	require.NoError(t, json.Unmarshal(claimed.Payload, &asked))
	assert.Nil(t, asked.AiAnswers, "answers about another text are no answer")
}
