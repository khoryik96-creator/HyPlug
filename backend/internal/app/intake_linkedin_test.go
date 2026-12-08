package app_test

// A LinkedIn profile imported as a candidate (the companion's side panel, or a
// pasted link; 1.149.0): the file comes with the profile's address, which the
// new candidate keeps, with the Source LinkedIn; a profile already in HyPlug,
// however its address is written and whoever may see them, is a duplicate.

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/url"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// addProfile sends one LinkedIn PDF to an import, with the profile it was saved from.
func (a *testApp) addProfile(token, importID, fileName, linkedinURL string, data []byte) *response {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, err := w.CreateFormFile("file", fileName)
	require.NoError(a.t, err)
	_, err = part.Write(data)
	require.NoError(a.t, err)
	require.NoError(a.t, w.WriteField("linkedinUrl", linkedinURL))
	require.NoError(a.t, w.Close())
	return a.request(http.MethodPost, "/v1/cv-imports/"+importID+"/files", token, &buf, "Content-Type", w.FormDataContentType())
}

func (a *testApp) linkedinImport(token string) string {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/cv-imports", token, map[string]any{"source": "linkedin"})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var imp api.CvImport
	res.JSON(&imp)
	return imp.Id
}

func itemOf(t *testing.T, res *response) api.CvImportItem {
	t.Helper()
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var it api.CvImportItem
	res.JSON(&it)
	return it
}

func TestALinkedInProfileImportedKeepsItsLinkAndSourceAndIsNotAddedTwice(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	imp := a.linkedinImport(token)

	first := itemOf(t, a.addProfile(token, imp, "LinkedIn - Nur Hana Rahim.pdf", "https://my.linkedin.com/in/Nur-Hana-Rahim-Example/?trk=x", pdfWith("hana")))
	assert.Equal(t, api.CvImportItemStatusReading, first.Status)
	var c api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+first.CandidateId.MustGet(), token, nil).JSON(&c)
	assert.Equal(t, "https://www.linkedin.com/in/Nur-Hana-Rahim-Example", c.LinkedinUrl.MustGet(), "the profile's own address, kept at once")
	assert.Equal(t, api.CandidateSource("linkedin"), c.Source.MustGet(), "the candidate's Source reads LinkedIn")

	// The same profile again, written otherwise each time (another file: not the same CV).
	for i, spelling := range []string{
		"linkedin.com/in/nur-hana-rahim-example", "http://www.linkedin.com/in/NUR-HANA-RAHIM-EXAMPLE/en", "https://www.linkedin.com/in/nur-hana-rahim-example/details/experience/",
	} {
		again := itemOf(t, a.addProfile(token, imp, "LinkedIn - Hana.pdf", spelling, pdfWith("hana again "+string(rune('a'+i)))))
		assert.Equal(t, api.CvImportItemStatusDuplicate, again.Status, spelling)
		assert.Equal(t, first.CandidateId.MustGet(), again.CandidateId.MustGet(), "linked to the candidate who has it")
		assert.Contains(t, again.Error.MustGet(), "has this LinkedIn profile", spelling)
	}
	got := a.cvImport(token, imp)
	assert.Equal(t, 1, got.Counts.Reading)
	assert.Equal(t, 3, got.Counts.Duplicate, "no second candidate")

	// Another profile is another candidate; a file without a link is as before.
	other := itemOf(t, a.addProfile(token, imp, "LinkedIn - Daniel Wong.pdf", "linkedin.com/in/daniel-wong-example", pdfWith("daniel")))
	assert.Equal(t, api.CvImportItemStatusReading, other.Status)
	assert.NotEqual(t, first.CandidateId.MustGet(), other.CandidateId.MustGet())

	// Not a person's profile: refused, nothing recorded.
	for _, bad := range []string{"https://www.linkedin.com/company/maju-logistik", "https://lnkd.in/abc", "https://example.com/in/hana"} {
		res := a.addProfile(token, imp, "x.pdf", bad, pdfWith("bad "+bad))
		assert.Equal(t, []string{"linkedinUrl"}, fieldNames(t, res.Error()), bad)
	}
	assert.Len(t, a.cvImport(token, imp).Items, 5)

	// The audit trail says which profile, and which candidate a duplicate was of.
	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(),
		`SELECT changes::text FROM audit_log WHERE entity_id = $1 AND action = 'cv_import.file_added' AND changes->>'status' = 'duplicate' LIMIT 1`, imp).Scan(&changes))
	assert.Contains(t, changes, first.CandidateId.MustGet())
	assert.Contains(t, changes, "https://www.linkedin.com/in/")

	// Without intake:create: refused.
	res := a.addProfile(tenant.Users[api.RoleViewer].Token, imp, "LinkedIn - Hana.pdf", "linkedin.com/in/someone-else", pdfWith("viewer"))
	assert.Equal(t, http.StatusForbidden, res.Status)
}

func TestTwoImportsOfOneLinkedInProfileAtOnceMakeOneCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	imports := []string{a.linkedinImport(token), a.linkedinImport(token), a.linkedinImport(token), a.linkedinImport(token)}
	items := make([]api.CvImportItem, len(imports))
	var wg sync.WaitGroup
	for i, imp := range imports {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res := a.addProfile(token, imp, "LinkedIn - Arjun Pillai.pdf", "linkedin.com/in/arjun-pillai-example", pdfWith("arjun "+imp))
			if res.Status == http.StatusCreated {
				res.JSON(&items[i])
			}
		}()
	}
	wg.Wait()
	made, dup := map[string]bool{}, 0
	for _, it := range items {
		switch it.Status {
		case api.CvImportItemStatusReading:
			made[it.CandidateId.MustGet()] = true
		case api.CvImportItemStatusDuplicate:
			dup++
		default:
			t.Fatalf("an import did not finish: %+v", it)
		}
	}
	assert.Len(t, made, 1, "one candidate, however many imports ran at once")
	assert.Equal(t, len(imports)-1, dup)
}

func TestALinkedInProfileIsADuplicateAcrossTheCompanyButNotAcrossCompanies(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	theirs := a.createCandidate(sourcer, map[string]any{"firstName": "Mei Ling", "lastName": "Example", "linkedinUrl": "linkedin.com/in/mei-ling-example"})
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter),
		"candidateScope": "own", "jobCandidates": false}, http.StatusOK)

	// A recruiter who sees only their own candidates does not add a colleague's again, nor learns their name.
	dup := itemOf(t, a.addProfile(recruiter, a.linkedinImport(recruiter), "LinkedIn - Mei Ling.pdf", "https://www.linkedin.com/in/Mei-Ling-Example/", pdfWith("mei")))
	assert.Equal(t, api.CvImportItemStatusDuplicate, dup.Status)
	assert.True(t, dup.CandidateId.IsNull(), "not one they may open")
	assert.True(t, dup.CandidateName.IsNull())
	assert.NotContains(t, dup.Error.MustGet(), "Mei Ling")
	assert.Contains(t, dup.Error.MustGet(), "colleague's candidate")
	// Whoever may see them is shown who.
	mine := itemOf(t, a.addProfile(sourcer, a.linkedinImport(sourcer), "LinkedIn - Mei Ling.pdf", "linkedin.com/in/mei-ling-example", pdfWith("mei 2")))
	assert.Equal(t, theirs.Id, mine.CandidateId.MustGet())
	assert.Contains(t, mine.Error.MustGet(), "Mei Ling Example has this LinkedIn profile")

	// Another company's candidate with that profile is nothing to this one.
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	elsewhere := other.Users[api.RoleRecruiter].Token
	made := itemOf(t, a.addProfile(elsewhere, a.linkedinImport(elsewhere), "LinkedIn - Mei Ling.pdf", "linkedin.com/in/mei-ling-example", pdfWith("mei 3")))
	assert.Equal(t, api.CvImportItemStatusReading, made.Status, "tenant isolation: a new candidate there")
	assert.NotEqual(t, theirs.Id, made.CandidateId.MustGet())
}

// checkProfile asks whether a LinkedIn profile is in HyPlug already (before its PDF is saved).
func (a *testApp) checkProfile(token, linkedinURL string) (*response, api.CvImportLinkedinCheck) {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/cv-imports/linkedin-check?linkedinUrl="+url.QueryEscape(linkedinURL), token, nil)
	var out api.CvImportLinkedinCheck
	if res.Status == http.StatusOK {
		res.JSON(&out)
	}
	return res, out
}

func TestTheCheckBeforeALinkedInPDFIsSavedCoversTheWholeCompany(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	theirs := a.createCandidate(sourcer, map[string]any{"firstName": "Farah", "lastName": "Example", "linkedinUrl": "linkedin.com/in/farah-example"})
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter),
		"candidateScope": "own", "jobCandidates": false}, http.StatusOK)

	// A colleague's candidate the recruiter may not see: in HyPlug, without who.
	res, got := a.checkProfile(recruiter, "https://my.linkedin.com/in/Farah-Example/?trk=x")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, got.InHyplug)
	assert.True(t, got.CandidateId.IsNull(), "not one they may open")
	assert.True(t, got.CandidateName.IsNull())
	assert.NotContains(t, string(res.Body), "Farah")
	// Whoever may see them is told who.
	_, got = a.checkProfile(sourcer, "linkedin.com/in/farah-example")
	assert.Equal(t, []any{true, theirs.Id, "Farah Example"}, []any{got.InHyplug, got.CandidateId.MustGet(), got.CandidateName.MustGet()})
	// A profile nobody has, and the same profile in another company: not in HyPlug.
	_, got = a.checkProfile(recruiter, "linkedin.com/in/nobody-has-this-example")
	assert.False(t, got.InHyplug)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, got = a.checkProfile(other.Users[api.RoleRecruiter].Token, "linkedin.com/in/farah-example")
	assert.False(t, got.InHyplug, "tenant isolation")

	// Not a person's profile: refused. Without intake:create: refused.
	res, _ = a.checkProfile(recruiter, "https://www.linkedin.com/company/maju-logistik")
	assert.Equal(t, []string{"linkedinUrl"}, fieldNames(t, res.Error()))
	res, _ = a.checkProfile(tenant.Users[api.RoleViewer].Token, "linkedin.com/in/farah-example")
	assert.Equal(t, http.StatusForbidden, res.Status)
}
