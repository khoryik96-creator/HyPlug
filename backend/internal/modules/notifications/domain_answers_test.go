package notifications

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestClientAnswerItems(t *testing.T) {
	at := time.Date(2026, 12, 13, 2, 0, 0, 0, time.UTC)
	app := Application{CandidateID: "cand_1", CandidateName: "Farid Hassan", JobTitle: "Finance Manager", CompanyName: "Maju Foods Bhd"}
	in := Inputs{Apps: map[string]Application{"app_1": app}, ClientAnswers: []ClientAnswer{
		{ID: "a1", ApplicationID: "app_1", JobID: "job_1", Decision: "approved", At: at},
		{ID: "a2", ApplicationID: "app_1", JobID: "job_1", Decision: "question", Comment: "Notice\n period?", At: at},
		{ID: "a3", ApplicationID: "app_1", JobID: "job_1", ChangedFrom: "rejected", At: at},
		{ID: "a4", ApplicationID: "app_1", JobID: "job_1", Decision: "rejected", ChangedFrom: "approved", At: at},
		{ID: "a5", ApplicationID: "app_1", JobID: "job_1", Decision: "question", ChangedFrom: "approved", Comment: "Salary?", At: at},
		{ID: "a6", ApplicationID: "app_1", JobID: "job_1", Decision: "approved", DoNotContact: true, At: at},
		{ID: "a7", ApplicationID: "gone", JobID: "job_1", Decision: "approved", At: at},
	}}
	items := clientAnswerItems(in, at.Add(time.Hour), time.UTC)
	require.Len(t, items, 6, "an application gone is left out")
	titles := make([]string, len(items))
	for i, it := range items {
		titles[i] = it.Title
	}
	assert.Equal(t, []string{
		"Client approved Farid Hassan", "Client has a question about Farid Hassan", "Client took back their rejection of Farid Hassan",
		"Client changed their answer: rejected Farid Hassan", "Client changed their answer: a question about Farid Hassan", "Client approved Farid Hassan",
	}, titles)
	assert.Equal(t, `Finance Manager, Maju Foods Bhd · "Notice period?"`, items[1].Detail)
	assert.Equal(t, "Finance Manager, Maju Foods Bhd · Waiting for their new answer", items[2].Detail)
	require.NotNil(t, items[0].Tell, "an approval: tell the candidate")
	require.NotNil(t, items[3].Tell, "a rejection too")
	for _, i := range []int{1, 2, 4, 5} {
		assert.Nil(t, items[i].Tell, "%s: nothing to tell, or not to be contacted", items[i].ID)
	}
	assert.Equal(t, "Finance Manager, Maju Foods Bhd", items[0].Detail, "after 30 minutes the answer stands")
}

// For 30 minutes the client may still change an approval or a rejection:
// the bell says until when, so the candidate is not told too soon.
func TestClientAnswerItemsSayUntilWhenTheAnswerMayChange(t *testing.T) {
	at := time.Date(2026, 12, 13, 2, 0, 0, 0, time.UTC)
	kl := time.FixedZone("MYT", 8*60*60)
	in := Inputs{Apps: map[string]Application{"app_1": {CandidateID: "cand_1", CandidateName: "Farid Hassan", JobTitle: "Finance Manager"}},
		ClientAnswers: []ClientAnswer{
			{ID: "a1", ApplicationID: "app_1", JobID: "job_1", Decision: "approved", Comment: "Let's meet him.", At: at},
			{ID: "a2", ApplicationID: "app_1", JobID: "job_1", Decision: "rejected", At: at},
			{ID: "a3", ApplicationID: "app_1", JobID: "job_1", Decision: "question", Comment: "Notice period?", At: at},
		}}
	items := clientAnswerItems(in, at.Add(10*time.Minute), kl)
	assert.Equal(t, `Finance Manager · "Let's meet him." · The client can change it until 10:30 AM`, items[0].Detail, "in the agency's time")
	assert.Equal(t, "Finance Manager · The client can change it until 10:30 AM", items[1].Detail)
	assert.NotNil(t, items[0].Tell, "still offered: the recruiter decides")
	assert.Equal(t, `Finance Manager · "Notice period?"`, items[2].Detail, "a question changes no stage")
	items = clientAnswerItems(in, at.Add(30*time.Minute), kl)
	assert.Equal(t, "Finance Manager", items[1].Detail, "30 minutes on, it stands")
}

func TestTellFor(t *testing.T) {
	app := Application{CandidateID: "cand_1", CandidateName: "Farid Hassan", JobTitle: "Finance Manager", CompanyName: "Maju Foods Bhd"}
	yes := TellFor(true, app, "app_1", "job_1")
	assert.Equal(t, Tell{CandidateID: "cand_1", CandidateName: "Farid Hassan", ApplicationID: "app_1", JobID: "job_1",
		Subject: "Good news about the Finance Manager role",
		Message: "Hi Farid,\n\nGood news: Maju Foods Bhd would like to meet you for the Finance Manager role. " +
			"I will be in touch shortly to arrange the interview. Could you let me know the days and times that suit you?"}, *yes)
	no := TellFor(false, Application{CandidateName: "", JobTitle: "Auditor"}, "app_2", "job_2")
	assert.Equal(t, "An update on the Auditor role", no.Subject)
	assert.Contains(t, no.Message, "Hi there,")
	assert.Contains(t, no.Message, "The client has decided not to take your application further this time.")
	assert.NotContains(t, TellFor(true, Application{CandidateName: "Wei", JobTitle: "Auditor"}, "", "").Message, "  ", "no company: no gap")
}
