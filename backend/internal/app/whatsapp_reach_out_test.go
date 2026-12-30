package app_test

// The WhatsApp button on a candidate's job (1.306.0): the message drafted for
// it, or a template of one's own filled for it, never says whose job it is.

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAFirstMessageAboutAJobNamesNoClient(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	maju := a.createCompany(token, map[string]any{"name": "Maju Foods Berhad", "website": "https://www.majufoods.com.my"})
	mei := a.createContact(token, map[string]any{"companyId": maju.Id, "firstName": "Mei", "lastName": "Tan"})
	job := a.createJob(token, map[string]any{"companyId": maju.Id, "contactId": mei.Id, "title": "Finance Manager (Maju Foods)", "workType": "full_time",
		"workArrangement": "hybrid", "location": "Menara Maju Foods, Jalan Contoh, 50450 Kuala Lumpur", "description": "Maju Foods makes noodles."})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/salary", token, map[string]any{"expectedVersion": 0,
		"range": map[string]any{"min": "11000", "max": "14000", "currency": "MYR", "period": "month"}}).Status)
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "phone": "012-345 6789"})
	app := a.addToJob(token, job.Id, dana.Id)

	ask := func(body map[string]any) *response {
		body["timeZone"], body["reachOut"] = "Asia/Kuala_Lumpur", true
		return a.request(http.MethodPost, "/v1/whatsapp-drafts", token, body)
	}
	draft := func(body map[string]any) api.WhatsAppDraft {
		t.Helper()
		body["candidateId"], body["applicationId"] = dana.Id, app.Id
		res := ask(body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		for _, whose := range []string{"Maju", "maju", "Mei", "Menara", "Jalan", "noodles", "11,000", "14,000"} {
			assert.NotContains(t, string(res.Body), whose)
		}
		var out api.WhatsAppDraft
		res.JSON(&out)
		return out
	}

	d := draft(map[string]any{})
	agency := draftValue(t, d, "agency.name")
	assert.Equal(t, "Hi Dana, this is Test recruiter from "+agency+".\n\n"+
		"I have a role that may suit you: Finance Manager in Kuala Lumpur (hybrid, full-time).\n\n"+
		"Are you open to a quick call this week?", d.Text)
	assert.Empty(t, d.Missing)
	require.Len(t, d.Numbers, 1)
	assert.Equal(t, "60123456789", *d.Numbers[0].ChatNumber)

	// What a field puts in at the cursor is without the client too.
	assert.Equal(t, "Finance Manager", draftValue(t, d, "job.title"))
	assert.Empty(t, draftValue(t, d, "company.name"))
	assert.Empty(t, draftValue(t, d, "company.unnamed"))
	assert.Empty(t, draftValue(t, d, "client.name"))

	// What the job's ad says instead of the client's name, once it has one:
	// the newest ad's that says something.
	ad := func(body map[string]any) {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/jobs/"+job.Id+"/ads", token, body)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	ad(map[string]any{"title": "Finance Manager", "clientDescription": "A growing company."})
	ad(map[string]any{"title": "Finance Manager", "clientDescription": "A leading Malaysian food maker. It is hiring."})
	ad(map[string]any{"title": "Finance Manager"})
	assert.Contains(t, draft(map[string]any{}).Text, "suit you: Finance Manager with a leading Malaysian food maker in Kuala Lumpur (hybrid, full-time).")

	// A template of one's own, filled for it.
	res := a.request(http.MethodPost, "/v1/whatsapp-templates", token, map[string]any{"name": "Client is hiring",
		"body": "Hi {{candidate.firstName}}, {{client.name}} of {{company.name}} is hiring a {{job.title}}. {{sender.name}}"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var tpl api.WhatsAppTemplate
	res.JSON(&tpl)
	d = draft(map[string]any{"templateId": tpl.Id})
	assert.Equal(t, "Hi Dana, [client.name] of a leading Malaysian food maker is hiring a Finance Manager. Test recruiter", d.Text)
	assert.Equal(t, []string{"client.name"}, d.Missing)
	assert.Equal(t, "a leading Malaysian food maker", draftValue(t, d, "company.unnamed"))

	// A template saved from such a message, used from the button beside the
	// phone number: it says no more there. Only the client's own fields do.
	res = a.request(http.MethodPost, "/v1/whatsapp-templates", token, map[string]any{"name": "First message",
		"body": "Hi {{candidate.firstName}}, I have a role: {{job.title}} with {{company.unnamed}}."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var saved api.WhatsAppTemplate
	res.JSON(&saved)
	elsewhere := func(body map[string]any) (d api.WhatsAppDraft) {
		t.Helper()
		body["timeZone"], body["candidateId"] = "Asia/Kuala_Lumpur", dana.Id
		res := a.request(http.MethodPost, "/v1/whatsapp-drafts", token, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&d)
		return d
	}
	d = elsewhere(map[string]any{"applicationId": app.Id, "templateId": saved.Id})
	assert.Equal(t, "Hi Dana, I have a role: Finance Manager with a leading Malaysian food maker.", d.Text)
	assert.Empty(t, d.Missing)
	assert.Equal(t, "Finance Manager", draftValue(t, d, "job.title"))
	assert.Equal(t, "a leading Malaysian food maker", draftValue(t, d, "company.unnamed"))
	assert.Equal(t, "Maju Foods Berhad", draftValue(t, d, "company.name"))
	assert.Empty(t, elsewhere(map[string]any{"applicationId": app.Id}).Text, "blank without a template")
	d = elsewhere(map[string]any{"templateId": saved.Id})
	assert.Equal(t, "Hi Dana, I have a role: [job.title] with [company.unnamed].", d.Text, "about no job")
	assert.Equal(t, []string{"job.title", "company.unnamed"}, d.Missing)

	// The company now goes by a name the ad had used for it: said no longer.
	company := map[string]any{"version": maju.Version, "name": "Leading Malaysian Food Maker Berhad"}
	res = a.request(http.MethodPatch, "/v1/companies/"+maju.Id, token, company)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = ask(map[string]any{"candidateId": dana.Id, "applicationId": app.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&d)
	assert.Contains(t, d.Text, "suit you: Finance Manager (Maju Foods) with a growing company in ")

	// It is about a candidate's job, and nothing else.
	hers := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	for _, c := range []struct {
		body  map[string]any
		field string
	}{
		{map[string]any{"candidateId": dana.Id}, "applicationId"},
		{map[string]any{"contactId": mei.Id, "applicationId": app.Id}, "candidateId"},
		{map[string]any{"candidateId": hers.Id, "applicationId": app.Id}, "applicationId"},
	} {
		res := ask(c.body)
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{c.field}, fieldNames(t, res.Error()))
	}

	// The message for that job from their own page is as it was: with the client.
	res = a.request(http.MethodPost, "/v1/whatsapp-drafts", token, map[string]any{"timeZone": "Asia/Kuala_Lumpur", "candidateId": dana.Id, "applicationId": app.Id, "templateId": tpl.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&d)
	assert.Equal(t, "Hi Dana, Mei Tan of Leading Malaysian Food Maker Berhad is hiring a Finance Manager (Maju Foods). Test recruiter", d.Text)
}

func draftValue(t *testing.T, d api.WhatsAppDraft, key string) string {
	t.Helper()
	for _, f := range d.Fields {
		if f.Key == key {
			return f.Value
		}
	}
	t.Fatalf("no field %s", key)
	return ""
}
