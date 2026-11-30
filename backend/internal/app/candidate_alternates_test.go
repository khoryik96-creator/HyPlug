package app_test

// A candidate's alternate (second) phone and email: kept like the first ones,
// one candidate per email whichever of the two it is in, found by search and
// the home search, a phone in common makes a possible duplicate, a merge
// keeps the duplicate's other email, a CV with their alternate ones goes to
// them, and WhatsApp offers both numbers.

import (
	"context"
	"maps"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestACandidatesAlternatePhoneAndEmail(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	siti := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aminah", "email": "siti@example.com", "phone": "012-345 6789",
		"altEmail": "  Siti.Personal@Example.com ", "altPhone": "+65 9123 4567"})
	assert.Equal(t, "siti.personal@example.com", string(siti.AltEmail.MustGet()), "tidied like the email")
	assert.Equal(t, "+6591234567", siti.AltPhone.MustGet(), "international form, like the phone")

	t.Run("not the same as the first, and a number that cannot be read is said", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates", token, map[string]any{"firstName": "Ali", "email": "ali@example.com", "altEmail": "ALI@example.com",
			"phone": "+60 12 111 2222", "altPhone": "012-111 2222", "lastName": ""})
		assert.ElementsMatch(t, []string{"altEmail", "altPhone"}, fieldNames(t, res.Error()))
		res = a.request(http.MethodPost, "/v1/candidates", token, map[string]any{"firstName": "Ali", "altPhone": "12"})
		assert.Equal(t, []string{"altPhone"}, fieldNames(t, res.Error()))
	})

	t.Run("one candidate per email, whichever of the two it is in", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates", token, map[string]any{"firstName": "Copy", "email": "siti.personal@example.com"})
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATEEMAIL, res.Error().Error.Code)
		res = a.request(http.MethodPost, "/v1/candidates", token, map[string]any{"firstName": "Copy", "altEmail": "siti@example.com"})
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		details := *res.Error().Error.Details
		assert.Equal(t, "altEmail", details["field"], "said which of the two")
		assert.Equal(t, siti.Id, details["existingCandidateId"])
		// Their own alternate email may stay as it is when the profile is saved again.
		res = a.request(http.MethodPatch, "/v1/candidates/"+siti.Id, token, map[string]any{"version": siti.Version, "location": "Kuala Lumpur"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&siti)
	})

	t.Run("found by the search and the home search by either", func(t *testing.T) {
		list := func(q string) []string {
			var page api.CandidatePage
			res := a.request(http.MethodGet, "/v1/candidates?q="+url.QueryEscape(q), token, nil)
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			res.JSON(&page)
			ids := make([]string, len(page.Items))
			for i, c := range page.Items {
				ids[i] = c.Id
			}
			return ids
		}
		assert.Equal(t, []string{siti.Id}, list("siti.personal"), "the alternate email's words")
		assert.Equal(t, []string{siti.Id}, list("+65 9123 4567"), "the alternate phone, however it is written")
		find := func(q string) []string {
			var out api.CandidateFind
			res := a.request(http.MethodGet, "/v1/candidates/find?q="+url.QueryEscape(q), token, nil)
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			res.JSON(&out)
			require.Len(t, out.Searches, 1)
			ids := make([]string, len(out.Searches[0].Items))
			for i, f := range out.Searches[0].Items {
				ids[i] = f.Id
			}
			return ids
		}
		assert.Equal(t, []string{siti.Id}, find("siti.personal@example.com"))
		assert.Equal(t, []string{siti.Id}, find("+6591234567"))
	})

	t.Run("a phone in common makes a possible duplicate, either way round", func(t *testing.T) {
		other := a.createCandidate(token, map[string]any{"firstName": "Nur", "lastName": "Hidayah", "phone": "+65 9123 4567"})
		var similar api.SimilarCandidateList
		res := a.request(http.MethodGet, "/v1/candidates/"+other.Id+"/similar", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&similar)
		require.Len(t, similar.Items, 1)
		assert.Equal(t, siti.Id, similar.Items[0].Candidate.Id)
		assert.Equal(t, []api.SimilarCandidateReasons{api.SimilarCandidateReasonsSamePhone}, similar.Items[0].Reasons)
		res = a.request(http.MethodGet, "/v1/candidates/"+siti.Id+"/similar", token, nil)
		res.JSON(&similar)
		require.Len(t, similar.Items, 1, "their alternate phone is the other's phone")
		assert.Equal(t, other.Id, similar.Items[0].Candidate.Id)
	})

	t.Run("WhatsApp offers both numbers", func(t *testing.T) {
		var d api.WhatsAppDraft
		res := a.request(http.MethodPost, "/v1/whatsapp-drafts", token, map[string]any{"candidateId": siti.Id, "timeZone": "Asia/Kuala_Lumpur"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&d)
		require.Len(t, d.Numbers, 2)
		assert.Equal(t, "Alternate phone", d.Numbers[1].Label)
		assert.Equal(t, "6591234567", *d.Numbers[1].ChatNumber)
	})
}

func TestMergingKeepsTheDuplicatesOtherEmailAsTheAlternate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	keep := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aminah", "email": "siti@work.example", "phone": "+60 12 345 6789"})
	dup := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aminah", "email": "siti@home.example", "phone": "+60 19 888 7777"})
	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var merged api.Candidate
	res.JSON(&merged)
	assert.Equal(t, "siti@work.example", string(merged.Email.MustGet()), "the kept candidate's email stays")
	assert.Equal(t, "siti@home.example", string(merged.AltEmail.MustGet()), "the duplicate's is not lost")
	assert.Equal(t, "+60198887777", merged.AltPhone.MustGet())
}

// A CV whose email and phone are a candidate's alternate ones goes to them
// (the import merges into them), and neither is then taken as their first
// as well: the merge does not copy the number, nor the CV the email.
func TestACVWithTheirAlternateEmailAndPhoneGoesToThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	lim := a.createCandidate(token, map[string]any{"firstName": "Lim", "lastName": "Wei Jie", "altEmail": "weijie.home@example.com", "altPhone": "+60 19 888 7777"})
	var imp api.CvImport
	a.request(http.MethodPost, "/v1/cv-imports", token, map[string]any{"source": "linkedin"}).JSON(&imp)
	var it api.CvImportItem
	a.upload("/v1/cv-imports/"+imp.Id+"/files", token, "", "Lim Wei Jie.pdf", pdfWith("Lim Wei Jie")).JSON(&it)
	text, profile := cvOf("Lim Wei Jie", "weijie.home@example.com", "linkedin.com/in/limweijie")
	text += "\n+60 19 888 7777"
	profile.Phone = sourced("+60 19 888 7777", "+60 19 888 7777")
	readImported(t, a, conn, it.Id, text, profile)

	got := a.cvImport(token, imp.Id).Items[0]
	require.Equal(t, api.CvImportItemStatusAdded, got.Status, "%+v", got)
	assert.Equal(t, lim.Id, got.CandidateId.MustGet())
	assert.True(t, got.Error.IsNull(), "%+v", got.Error)
	var c api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+lim.Id, token, nil).JSON(&c)
	assert.True(t, c.Email.IsNull(), "their alternate email is not their email too")
	assert.True(t, c.Phone.IsNull(), "nor their alternate phone their phone")
	assert.Equal(t, "weijie.home@example.com", string(c.AltEmail.MustGet()))
	assert.Equal(t, "+60198887777", c.AltPhone.MustGet())
	assert.Equal(t, "https://www.linkedin.com/in/limweijie", c.LinkedinUrl.MustGet(), "the rest of the CV is filled in")
	res := a.request(http.MethodPatch, "/v1/candidates/"+lim.Id, token, map[string]any{"version": c.Version, "location": "Penang"})
	assert.Equal(t, http.StatusOK, res.Status, "the profile still saves: %s", res.Body)
}

// A CV added on the candidate's page, with their alternate email and phone,
// still brings the profile up to date (its job): those are not taken as their
// first email and phone too, which the rules refuse.
func TestTheirNewestCVWithTheirAlternatesStillUpdatesThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	lim := a.createCandidate(token, map[string]any{"firstName": "Lim", "lastName": "Wei Jie", "altEmail": "weijie.home@example.com", "altPhone": "+60 19 888 7777"})
	c := readOnTheirPage(t, a, token, lim.Id, "weijie.home@example.com", "+60 19 888 7777")
	assert.Equal(t, "Senior Analyst", c.CurrentTitle.MustGet(), "the profile is brought up to date")
	assert.True(t, c.Email.IsNull(), "their alternate email is not their email too")
	assert.True(t, c.Phone.IsNull(), "nor their alternate phone their phone")
	assert.Equal(t, "weijie.home@example.com", string(c.AltEmail.MustGet()))
	assert.Equal(t, "+60198887777", c.AltPhone.MustGet())
}

// Their own number written another way on the CV (012-...) is not taken as a
// second number, and the profile is still brought up to date.
func TestTheirNumberWrittenAnotherWayOnTheirCVIsNotASecondOne(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	lim := a.createCandidate(token, map[string]any{"firstName": "Lim", "lastName": "Wei Jie", "phone": "+60 12 345 6789"})
	c := readOnTheirPage(t, a, token, lim.Id, "weijie@example.com", "012-345 6789")
	assert.Equal(t, "Senior Analyst", c.CurrentTitle.MustGet(), "the profile is brought up to date")
	assert.Equal(t, "+60123456789", c.Phone.MustGet())
	assert.True(t, c.AltPhone.IsNull(), "the same number is not a second one")
	assert.Equal(t, "weijie@example.com", string(c.Email.MustGet()), "an empty email is filled")
}

// readOnTheirPage adds a CV with this email and phone and a current job
// (Senior Analyst) on the candidate's page, reads it, and returns them after.
func readOnTheirPage(t *testing.T, a *testApp, token, candidateID, email, phone string) api.Candidate {
	t.Helper()
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "original", "cv.pdf", pdfWith(candidateID))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	text, profile := cvOf("Lim Wei Jie", email, "linkedin.com/in/limweijie")
	text += "\n" + phone + "\nSenior Analyst | Maju Berhad"
	profile.Phone = sourced(phone, phone)
	profile.Experience = []api.ParsedJob{{Title: sourced("Senior Analyst", "Senior Analyst"), Company: sourced("Maju Berhad", "Maju Berhad"),
		Current: true, StartDate: nullable.NewNullableWithValue("2022")}}
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, text))
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc.Id), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
		DocumentId: doc.Id, Profile: nullable.NewNullableWithValue(*profile), ErrorMessage: nullable.NewNullNullable[string](),
	})
	var c api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+candidateID, token, nil).JSON(&c)
	return c
}

// One candidate per email holds when two saves come at once (the unique index
// only covers email against email): a save waits while the same email is
// being saved elsewhere, then sees it and is refused.
func TestASaveWaitsWhileTheSameEmailIsBeingSaved(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	other, err := testutil.Current.Admin.Begin(ctx) // another save holding the email
	require.NoError(t, err)
	defer func() { _ = other.Rollback(ctx) }()
	_, err = other.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('candidate email ' || $1 || ' ' || $2, 0))`, tenant.ID, "aina@example.com")
	require.NoError(t, err)

	done := make(chan int, 1)
	go func() {
		done <- a.request(http.MethodPost, "/v1/candidates", token, map[string]any{"firstName": "Badrul", "altEmail": "aina@example.com"}).Status
	}()
	select {
	case status := <-done:
		t.Fatalf("saved (%d) while the email was being saved elsewhere", status)
	case <-time.After(500 * time.Millisecond):
	}
	require.NoError(t, other.Rollback(ctx))
	assert.Equal(t, http.StatusCreated, <-done, "saved once the other save let go")
}

// One candidate per email holds across the company: a recruiter who sees only
// their own candidates cannot give one an email that a candidate they cannot
// see has, as either of the two, and is not told who has it.
func TestAnEmailACandidateYouCannotSeeHasIsRefusedUnnamed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	a.createCandidate(owner, map[string]any{"firstName": "Hidden", "email": "nadia@example.com", "altEmail": "nadia.home@example.com"})

	for _, body := range []map[string]any{
		{"firstName": "Nadia", "altEmail": "nadia@example.com"},   // their email as an alternate
		{"firstName": "Nadia", "email": "nadia.home@example.com"}, // their alternate as an email
	} {
		res := a.request(http.MethodPost, "/v1/candidates", recruiter, body)
		require.Equal(t, http.StatusConflict, res.Status, "%v: %s", body, res.Body)
		assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATEEMAIL, res.Error().Error.Code)
		if d := res.Error().Error.Details; d != nil {
			assert.NotContains(t, *d, "existingCandidateId", "someone they may not see is not named")
			assert.NotContains(t, *d, "existingCandidateName")
		}
	}
}

// A candidate in the Bin cannot be restored while another has their email or
// alternate email, as either of the two.
func TestABinnedCandidateWhoseEmailIsNowAnAlternateIsNotRestored(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	for _, c := range []struct{ theirs, now map[string]any }{
		{map[string]any{"email": "ravi@example.com"}, map[string]any{"altEmail": "ravi@example.com"}},
		{map[string]any{"altEmail": "ravi.home@example.com"}, map[string]any{"email": "ravi.home@example.com"}},
	} {
		binned := a.createCandidate(recruiter, plus(map[string]any{"firstName": "Ravi"}, c.theirs))
		res := a.bin(admin, map[string]any{"kind": "candidate", "id": binned.Id})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var entry api.BinEntry
		res.JSON(&entry)
		a.createCandidate(recruiter, plus(map[string]any{"firstName": "Ravi", "lastName": "Shankar"}, c.now)) // free while binned
		res = a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", admin, nil)
		require.Equal(t, http.StatusConflict, res.Status, "%v: %s", c.theirs, res.Body)
		assert.Equal(t, api.ErrorCodeBINRESTORECONFLICT, res.Error().Error.Code)
	}
}

// plus is a copy of base with more's keys added.
func plus(base, more map[string]any) map[string]any {
	out := maps.Clone(base)
	maps.Copy(out, more)
	return out
}
