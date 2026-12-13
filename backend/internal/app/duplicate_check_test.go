package app_test

// The one duplicate check (1.192.0): every way a candidate comes in asks who
// they already are by the same rules. The same email (either of their two,
// any case) or LinkedIn profile joins them; the same phone joins only when the
// names agree, and otherwise a new candidate is made and the pair is put on
// the list to review. A WhatsApp chat's number and an email sender's address
// fill an empty phone or email when the sender's name agrees with the CV's.

import (
	"bytes"
	"context"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// addCV sends one file to an import with more form fields (who sent it).
func (a *testApp) addCV(token, importID, fileName string, data []byte, fields map[string]string) api.CvImportItem {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for k, v := range fields {
		require.NoError(a.t, w.WriteField(k, v))
	}
	part, err := w.CreateFormFile("file", fileName)
	require.NoError(a.t, err)
	_, err = part.Write(data)
	require.NoError(a.t, err)
	require.NoError(a.t, w.Close())
	return itemOf(a.t, a.request(http.MethodPost, "/v1/cv-imports/"+importID+"/files", token, &buf, "Content-Type", w.FormDataContentType()))
}

// cvSaying is a CV's text and what reading it found: the name, and an email,
// phone and LinkedIn link when given ("" for none), each quoting the text.
func cvSaying(name, email, phone, linkedinURL string) (string, *api.ParsedProfile) {
	p := &api.ParsedProfile{Parser: "rules@1", FullName: sourced(name, name), Skills: []api.SourcedText{}, Experience: []api.ParsedJob{}, Education: []api.ParsedEducation{}}
	lines := []string{name}
	for _, f := range []struct {
		value string
		at    *nullable.Nullable[api.SourcedText]
	}{{email, &p.Email}, {phone, &p.Phone}, {linkedinURL, &p.LinkedinUrl}} {
		if f.value != "" {
			*f.at, lines = sourced(f.value, f.value), append(lines, f.value)
		}
	}
	return strings.Join(lines, "\n"), p
}

// importRead imports one file (with who sent it) and plays the AI worker
// reading it, then returns the file's item as the import shows it.
func importRead(t *testing.T, a *testApp, conn *pgx.Conn, token, fileName string, fields map[string]string, text string, profile *api.ParsedProfile) api.CvImportItem {
	t.Helper()
	imp := a.linkedinImport(token)
	it := a.addCV(token, imp, fileName, pdfWith(fileName), fields)
	readImported(t, a, conn, it.Id, text, profile)
	got := a.cvImport(token, imp).Items[0]
	require.NotEqual(t, api.CvImportItemStatusReading, got.Status, "%+v", got)
	return got
}

// reviewPairs are the candidates put on the list to review with id, and how id came in.
func reviewPairs(t *testing.T, id string) map[string]string {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT other_id, via FROM candidate_duplicate_review WHERE candidate_id = $1`, id)
	require.NoError(t, err)
	out := map[string]string{}
	for rows.Next() {
		var other, via string
		require.NoError(t, rows.Scan(&other, &via))
		out[other] = via
	}
	require.NoError(t, rows.Err())
	return out
}

// auditChanges are the changes of each audit entry about id with action, oldest first.
func auditChanges(t *testing.T, id, action string) []map[string]any {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(),
		`SELECT changes FROM audit_log WHERE entity_id = $1 AND action = $2 ORDER BY created_at, id`, id, action)
	require.NoError(t, err)
	var out []map[string]any
	for rows.Next() {
		var c map[string]any
		require.NoError(t, rows.Scan(&c))
		out = append(out, c)
	}
	require.NoError(t, rows.Err())
	return out
}

// careersAd publishes an ad for a new job and returns where to apply and the job.
func careersAd(t *testing.T, a *testApp, token string) (applyPath, jobID string) {
	t.Helper()
	var me api.Me
	a.request(http.MethodGet, "/v1/me", token, nil).JSON(&me)
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	ad := a.adRequest(http.MethodPost, "/v1/jobs/"+job.Id+"/ads", token, map[string]any{"title": "Finance Manager", "description": "Lead the finance team."}, http.StatusCreated)
	a.adRequest(http.MethodPatch, "/v1/job-ads/"+ad.Id, token, map[string]any{"version": ad.Version, "status": "published"}, http.StatusOK)
	return "/v1/public/careers/" + me.Tenant.CareersSlug + "/ads/" + ad.Id + "/applications", job.Id
}

// applicants are the candidates on a job, by id.
func applicants(a *testApp, token, jobID string) []string {
	var ids []string
	for _, app := range a.request(http.MethodGet, "/v1/jobs/"+jobID+"/applications", token, nil).Map()["items"].([]any) {
		ids = append(ids, app.(map[string]any)["candidateId"].(string))
	}
	return ids
}

func TestTheSameEmailJoinsTheCandidateEveryWayIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.tan@example.com",
		"altEmail": "mei.home@example.com", "currentTitle": "Accountant"})

	row := map[string]any{"firstName": "Mei Ling", "lastName": "Tan", "email": "MEI.HOME@example.com", "phone": "012-345 6789",
		"currentTitle": "Finance Manager", "location": "Penang"}
	t.Run("Add candidate refuses, naming them", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates", token, row)
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATEEMAIL, res.Error().Error.Code)
		assert.Equal(t, mei.Id, (*res.Error().Error.Details)["existingCandidateId"])
	})

	t.Run("a spreadsheet's row joins them, filling only what is empty", func(t *testing.T) {
		row["joinExisting"] = true
		res := a.request(http.MethodPost, "/v1/candidates", token, row)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var joined api.CandidateJoined
		res.JSON(&joined)
		assert.Equal(t, mei.Id, joined.Candidate.Id, "their alternate email, in another case")
		assert.Equal(t, api.CandidateJoinedJoinedByEmail, joined.JoinedBy)
		assert.ElementsMatch(t, []string{"phone", "location"}, joined.Filled)
		assert.Equal(t, "Mei", joined.Candidate.FirstName, "nothing they have is changed")
		assert.Equal(t, "Accountant", joined.Candidate.CurrentTitle.MustGet())
		assert.Equal(t, "+60123456789", joined.Candidate.Phone.MustGet())
		assert.Equal(t, "Penang", joined.Candidate.Location.MustGet())
		entries := auditChanges(t, mei.Id, "candidate.joined")
		require.Len(t, entries, 1)
		assert.Equal(t, map[string]any{"by": "email", "via": "spreadsheet", "filled": []any{"phone", "location"}}, entries[0], "ids and field names only")
	})

	t.Run("an application joins them, unchanged", func(t *testing.T) {
		applyPath, jobID := careersAd(t, a, token)
		form := map[string]string{"firstName": "Someone", "lastName": "Else", "email": "Mei.Tan@Example.com", "consent": "yes"}
		require.Equal(t, http.StatusAccepted, a.apply(applyPath, form, "Mei CV.pdf", pdfWith("mei careers")).Status)
		assert.Equal(t, []string{mei.Id}, applicants(a, token, jobID))
		var same api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+mei.Id, token, nil).JSON(&same)
		assert.Equal(t, "Mei", same.FirstName, "a public form never overwrites the profile")
		entries := auditChanges(t, mei.Id, "candidate.joined")
		require.Len(t, entries, 2)
		assert.Equal(t, "email", entries[1]["by"])
		assert.Equal(t, "careers", entries[1]["via"])
	})
}

func TestTheSameLinkedInProfileJoinsTheCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	farid := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan", "linkedinUrl": "linkedin.com/in/farid-hassan-example", "location": "Shah Alam"})

	t.Run("a CV whose LinkedIn link is theirs is added to them, though no link was sent with the file", func(t *testing.T) {
		text, profile := cvSaying("Farid Hassan", "farid.h@example.com", "", "https://my.linkedin.com/in/Farid-Hassan-Example")
		got := importRead(t, a, conn, token, "Farid CV.pdf", nil, text, profile)
		assert.Equal(t, api.CvImportItemStatusAdded, got.Status)
		assert.Equal(t, farid.Id, got.CandidateId.MustGet())
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+farid.Id, token, nil).JSON(&c)
		assert.Equal(t, "farid.h@example.com", string(c.Email.MustGet()), "an empty field is filled from the CV")
		assert.Equal(t, "Shah Alam", c.Location.MustGet())
		entries := auditChanges(t, farid.Id, "candidate.joined")
		require.Len(t, entries, 1)
		assert.Equal(t, "linkedin", entries[0]["by"])
		assert.Equal(t, "cv_import", entries[0]["via"])
	})

	t.Run("Add candidate refuses, naming them; a spreadsheet's row joins them", func(t *testing.T) {
		body := map[string]any{"firstName": "Farid", "linkedinUrl": "http://www.linkedin.com/in/FARID-HASSAN-EXAMPLE/en?trk=x"}
		res := a.request(http.MethodPost, "/v1/candidates", token, body)
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		e := res.Error()
		assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATELINKEDIN, e.Error.Code)
		assert.Equal(t, farid.Id, (*e.Error.Details)["existingCandidateId"])
		assert.Equal(t, "Farid Hassan", (*e.Error.Details)["existingCandidateName"])
		body["joinExisting"] = true
		res = a.request(http.MethodPost, "/v1/candidates", token, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var joined api.CandidateJoined
		res.JSON(&joined)
		assert.Equal(t, farid.Id, joined.Candidate.Id)
		assert.Equal(t, api.CandidateJoinedJoinedByLinkedin, joined.JoinedBy)
		assert.Empty(t, joined.Filled)
	})
}

func TestTheSamePhoneJoinsTheCandidateWhenTheNamesAgree(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	farid := a.createCandidate(token, map[string]any{"firstName": "Muhammad Farid", "lastName": "bin Hassan", "phone": "+60 12-345 6789"})

	t.Run("an application with the number written locally", func(t *testing.T) {
		applyPath, jobID := careersAd(t, a, token)
		form := map[string]string{"firstName": "Farid", "lastName": "Hassan", "email": "farid.new@example.com", "phone": "012-345 6789", "consent": "yes"}
		require.Equal(t, http.StatusAccepted, a.apply(applyPath, form, "Farid CV.pdf", pdfWith("farid careers")).Status)
		assert.Equal(t, []string{farid.Id}, applicants(a, token, jobID), "no second Farid")
		entries := auditChanges(t, farid.Id, "candidate.joined")
		require.Len(t, entries, 1)
		assert.Equal(t, "phone", entries[0]["by"])
	})

	t.Run("a CV with an initial for a name", func(t *testing.T) {
		text, profile := cvSaying("M. Farid Hassan", "farid.cv@example.com", "0123456789", "")
		got := importRead(t, a, conn, token, "M Farid Hassan.pdf", nil, text, profile)
		assert.Equal(t, api.CvImportItemStatusAdded, got.Status)
		assert.Equal(t, farid.Id, got.CandidateId.MustGet())
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+farid.Id, token, nil).JSON(&c)
		assert.Equal(t, "Muhammad Farid", c.FirstName, "their own name stays")
		assert.Equal(t, "farid.cv@example.com", string(c.Email.MustGet()), "the empty email is filled from the CV")
	})

	t.Run("Add candidate refuses, naming them", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates", token, map[string]any{"firstName": "Farid", "lastName": "Hassan", "phone": "+60123456789"})
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATEPHONE, res.Error().Error.Code)
		assert.Equal(t, farid.Id, (*res.Error().Error.Details)["existingCandidateId"])
	})
}

func TestTheSamePhoneWithAnotherNameMakesANewCandidateToReview(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	nurul := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Huda", "phone": "+60 13-222 3333"})

	added := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan", "phone": "013-222 3333"})
	assert.NotEqual(t, nurul.Id, added.Id, "Add candidate adds them")
	assert.Equal(t, map[string]string{nurul.Id: "add_candidate"}, reviewPairs(t, added.Id), "and the pair is put on the list to review")
	flagged := auditChanges(t, added.Id, "candidate.duplicate_flagged")
	require.Len(t, flagged, 1)
	assert.Equal(t, map[string]any{"otherId": nurul.Id, "reason": "same_phone", "via": "add_candidate"}, flagged[0], "ids only")

	text, profile := cvSaying("Aisyah Rahman", "aisyah@example.com", "013-222 3333", "")
	got := importRead(t, a, conn, token, "Aisyah Rahman.pdf", nil, text, profile)
	assert.Equal(t, api.CvImportItemStatusCreated, got.Status, "a CV with their number and another name is a new candidate")
	assert.NotContains(t, []string{nurul.Id, added.Id}, got.CandidateId.MustGet())
	assert.Equal(t, map[string]string{nurul.Id: "cv_import", added.Id: "cv_import"}, reviewPairs(t, got.CandidateId.MustGet()))

	applyPath, jobID := careersAd(t, a, token)
	form := map[string]string{"firstName": "Hafiz", "lastName": "Rahman", "email": "hafiz@example.com", "phone": "+60132223333", "consent": "yes"}
	require.Equal(t, http.StatusAccepted, a.apply(applyPath, form, "Hafiz CV.pdf", pdfWith("hafiz careers")).Status)
	ids := applicants(a, token, jobID)
	require.Len(t, ids, 1)
	assert.NotContains(t, []string{nurul.Id, added.Id, got.CandidateId.MustGet()}, ids[0], "an application with another name is a new candidate")
	assert.Len(t, reviewPairs(t, ids[0]), 3)
	assert.Equal(t, "careers", reviewPairs(t, ids[0])[nurul.Id])
	var them api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+nurul.Id, token, nil).JSON(&them)
	assert.Equal(t, "Nurul", them.FirstName, "the candidate already here is unchanged")
}

func TestASendersNumberAndAddressFillWhatIsEmptyWhenTheNameAgrees(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	get := func(id string) api.Candidate {
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+id, token, nil).JSON(&c)
		return c
	}

	t.Run("a WhatsApp chat's number fills a new candidate's empty phone", func(t *testing.T) {
		text, profile := cvSaying("Siti Aminah binti Ahmad", "siti.aminah@example.com", "", "")
		got := importRead(t, a, conn, token, "CV from Siti Aminah on WhatsApp.pdf", map[string]string{"senderName": "Siti Aminah", "senderPhone": "60127778888"}, text, profile)
		assert.Equal(t, api.CvImportItemStatusCreated, got.Status)
		assert.Equal(t, "+60127778888", get(got.CandidateId.MustGet()).Phone.MustGet())
		var kept *string
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT sender_phone FROM cv_import_item WHERE id = $1`, got.Id).Scan(&kept))
		assert.Nil(t, kept, "the chat's number is not kept once the file is read")
	})

	t.Run("and the empty phone of the candidate already here", func(t *testing.T) {
		aina := a.createCandidate(token, map[string]any{"firstName": "Nur Aina", "lastName": "Zulkifli", "email": "aina@example.com"})
		text, profile := cvSaying("Nur Aina Zulkifli", "aina@example.com", "", "")
		got := importRead(t, a, conn, token, "Aina.pdf", map[string]string{"senderName": "Aina Zulkifli", "senderPhone": "+60 19-555 1234"}, text, profile)
		assert.Equal(t, api.CvImportItemStatusAdded, got.Status)
		assert.Equal(t, aina.Id, got.CandidateId.MustGet())
		assert.Equal(t, "+60195551234", get(aina.Id).Phone.MustGet())
		filled := auditChanges(t, aina.Id, "candidate.contact_filled")
		require.Len(t, filled, 1)
		assert.Equal(t, map[string]any{"filled": []any{"phone"}, "from": "sender"}, filled[0], "field names only")
	})

	t.Run("a number they have is never changed", func(t *testing.T) {
		hafiz := a.createCandidate(token, map[string]any{"firstName": "Hafiz", "lastName": "Rahman", "email": "hafiz.r@example.com", "phone": "+60 11-1111 1111"})
		text, profile := cvSaying("Hafiz Rahman", "hafiz.r@example.com", "", "")
		got := importRead(t, a, conn, token, "Hafiz.pdf", map[string]string{"senderName": "Hafiz", "senderPhone": "+60 17-999 0000"}, text, profile)
		assert.Equal(t, hafiz.Id, got.CandidateId.MustGet())
		assert.Equal(t, "+601111111111", get(hafiz.Id).Phone.MustGet())
	})

	t.Run("a chat with another name is not theirs", func(t *testing.T) {
		text, profile := cvSaying("Ahmad Faizal", "faizal@example.com", "", "")
		got := importRead(t, a, conn, token, "Faizal.pdf", map[string]string{"senderName": "Mum", "senderPhone": "+60 17-111 2222"}, text, profile)
		assert.Equal(t, api.CvImportItemStatusCreated, got.Status)
		assert.True(t, get(got.CandidateId.MustGet()).Phone.IsNull(), "the chat's number is not put on them")
	})

	t.Run("who sent a file that is never read is not kept", func(t *testing.T) {
		sender := map[string]string{"senderName": "Farid Hassan", "senderPhone": "+60 12-888 9999", "senderEmail": "farid.sender@example.com"}
		imp := a.linkedinImport(token)
		notCV := a.addCV(token, imp, "Farid.zip", []byte("PK\x03\x04 not a CV"), sender)
		require.Equal(t, api.CvImportItemStatusFailed, notCV.Status)
		first := a.addCV(token, imp, "Farid Hassan.pdf", pdfWith("farid hassan sender"), sender)
		again := a.addCV(token, imp, "Farid Hassan again.pdf", pdfWith("farid hassan sender"), sender)
		require.Equal(t, api.CvImportItemStatusDuplicate, again.Status, "the same file again is skipped")
		for _, id := range []string{notCV.Id, again.Id} {
			var name, phone, email *string
			require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT sender_name, sender_phone, sender_email FROM cv_import_item WHERE id = $1`, id).Scan(&name, &phone, &email))
			assert.Nil(t, name, "a file never read keeps nobody's name")
			assert.Nil(t, phone)
			assert.Nil(t, email)
		}
		var kept *string
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT sender_phone FROM cv_import_item WHERE id = $1`, first.Id).Scan(&kept))
		assert.NotNil(t, kept, "a file being read keeps it until it is read")
	})

	t.Run("an email sender's address fills an empty email", func(t *testing.T) {
		text, profile := cvSaying("Lim Wei Jie", "", "", "")
		got := importRead(t, a, conn, token, "Lim Wei Jie.pdf", map[string]string{"senderName": "Wei Jie Lim", "senderEmail": "WeiJie.Lim@Example.com"}, text, profile)
		assert.Equal(t, api.CvImportItemStatusCreated, got.Status)
		assert.Equal(t, "weijie.lim@example.com", string(get(got.CandidateId.MustGet()).Email.MustGet()))
	})
}

// Joining someone already here fills their empty fields: a change to them. A
// role that may add candidates but not change them is refused instead, as
// Add candidate refuses (naming them); a role that may not change a
// candidate's status does not set it by joining.
func TestASpreadsheetRowJoinsOnlyAsFarAsTheRoleMayChangeTheCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	mei := a.createCandidate(rec, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.tan@example.com"})
	get := func() api.Candidate {
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+mei.Id, rec, nil).JSON(&c)
		return c
	}
	defaults := authz.PermissionsForRole(api.RoleRecruiter)
	row := map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.tan@example.com", "location": "Penang", "availability": "looking", "joinExisting": true}

	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without(defaults, api.PermissionCandidatesUpdate),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	res := a.request(http.MethodPost, "/v1/candidates", rec, row)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATEEMAIL, res.Error().Error.Code)
	assert.Equal(t, mei.Id, (*res.Error().Error.Details)["existingCandidateId"], "named, as Add candidate names them")
	assert.True(t, get().Location.IsNull(), "nothing of theirs is filled by a role that may not change them")
	assert.Empty(t, auditChanges(t, mei.Id, "candidate.joined"))

	a.setRole(owner, "recruiter", map[string]any{"version": 1, "permissions": without(defaults, api.PermissionCandidatesStatusUpdate),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	res = a.request(http.MethodPost, "/v1/candidates", rec, row)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var joined api.CandidateJoined
	res.JSON(&joined)
	assert.Equal(t, []string{"location"}, joined.Filled, "their status is not set by a role that may not change it")
	assert.Equal(t, "Penang", get().Location.MustGet())
	assert.True(t, get().Availability.IsNull())
}
