package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// readAgain plays a recruiter reading a CV again (its review, read by older
// rules) and the AI worker reading it with a newer reader: the same text,
// then these details.
func readAgain(t *testing.T, a *testApp, token, documentID, text string, profile api.ParsedProfile) {
	t.Helper()
	conn := aiConnFor(t)
	res := a.request(http.MethodPost, "/v1/documents/"+documentID+"/parse", token, nil)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	readNewCV(t, a, conn, documentID, text, profile)
}

func answerSuggestion(t *testing.T, a *testApp, token, candidateID, field, choice string) api.Candidate {
	t.Helper()
	res := a.request(http.MethodPost, "/v1/candidates/"+candidateID+"/cv-suggestions/"+field, token, map[string]any{"choice": choice})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var c api.Candidate
	res.JSON(&c)
	return c
}

func suggestionsOf(c api.Candidate) map[string]api.CvSuggestion {
	out := map[string]api.CvSuggestion{}
	if c.CvSuggestions != nil {
		for _, s := range *c.CvSuggestions {
			out[string(s.Field)] = s
		}
	}
	return out
}

// A recruiter's fix stays when the CV is read again (a newer reader): what
// the CV says instead is offered beside it, "Use the CV's" puts it in, and
// "Keep mine" keeps theirs, not offered again while the CV says the same.
func TestARecruitersFixSurvivesTheCVReadAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	conn := aiConnFor(t)
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})

	const text = "SITI AISYAH\nKuala Lumpur\nFinance Manager | XYZ Berhad | Mar 2025 - Present\nIFRS\n"
	profile := cvProfile("Kuala Lumpur", cvJob("Finance Manager", "XYZ Berhad", "Mar 2025 - Present", "2025-03", true))
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	readNewCV(t, a, conn, doc.Id, text, profile)
	got := getCandidate(t, a, token, c.Id)
	require.Equal(t, "Finance Manager", got.CurrentTitle.MustGet(), "the CV fills the empty profile")
	assert.Empty(t, suggestionsOf(got))

	// The recruiter corrects the title and the location.
	res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{
		"version": got.Version, "currentTitle": "Head of Finance", "location": "Shah Alam",
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	profile.Parser = "rules@99" // a newer reader
	readAgain(t, a, token, doc.Id, text, profile)
	got = getCandidate(t, a, token, c.Id)
	assert.Equal(t, "Head of Finance", got.CurrentTitle.MustGet(), "the recruiter's fix stays")
	assert.Equal(t, "Shah Alam", got.Location.MustGet())
	assert.Equal(t, "XYZ Berhad", got.CurrentCompany.MustGet(), "what the CV set is the CV's")
	offered := suggestionsOf(got)
	require.Len(t, offered, 2, "what the CV says instead is offered")
	assert.Equal(t, "Finance Manager", offered["currentTitle"].Value)
	assert.Equal(t, doc.Id, offered["currentTitle"].DocumentId)
	assert.Equal(t, "Kuala Lumpur", offered["location"].Value)
	var changes map[string]any
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT changes FROM audit_log WHERE tenant_id = $1 AND entity_id = $2
		AND action = 'candidate.updated_from_cv' ORDER BY created_at DESC LIMIT 1`, tenant.ID, c.Id).Scan(&changes))
	assert.ElementsMatch(t, []any{"currentTitle", "location"}, changes["suggested"], "field names only")

	viewer := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/cv-suggestions/currentTitle", tenant.Users[api.RoleViewer].Token, map[string]any{"choice": "use"})
	assert.Equal(t, http.StatusForbidden, viewer.Status, "answering is editing the profile")

	used := answerSuggestion(t, a, token, c.Id, "currentTitle", "use")
	assert.Equal(t, "Finance Manager", used.CurrentTitle.MustGet(), "Use the CV's")
	assert.Greater(t, used.Version, got.Version, "an editor opened before sees the change")
	assert.NotContains(t, suggestionsOf(used), "currentTitle", "answered")

	kept := answerSuggestion(t, a, token, c.Id, "location", "keep")
	assert.Equal(t, "Shah Alam", kept.Location.MustGet(), "Keep mine")
	assert.Empty(t, suggestionsOf(kept))
	again := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/cv-suggestions/location", token, map[string]any{"choice": "use"})
	assert.Equal(t, http.StatusNotFound, again.Status, "answered already")

	t.Run("read again, a kept value is not offered again; the CV's own value follows the CV", func(t *testing.T) {
		newer := cvProfile("Kuala Lumpur", cvJob("Group Finance Manager", "XYZ Berhad", "Mar 2025 - Present", "2025-03", true))
		newer.Parser = "rules@100"
		readAgain(t, a, token, doc.Id, text+"Group Finance Manager\n", newer)
		now := getCandidate(t, a, token, c.Id)
		assert.Equal(t, "Group Finance Manager", now.CurrentTitle.MustGet(), "the title is the CV's since Use the CV's")
		assert.Equal(t, "Shah Alam", now.Location.MustGet())
		assert.Empty(t, suggestionsOf(now), "Keep mine is remembered while the CV says the same")
	})

	t.Run("a person's new value answers the suggestion", func(t *testing.T) {
		now := getCandidate(t, a, token, c.Id)
		res := a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{"version": now.Version, "currentCompany": "XYZ Group"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		other := cvProfile("Kuala Lumpur", cvJob("Group Finance Manager", "XYZ Holdings", "Mar 2025 - Present", "2025-03", true))
		other.Parser = "rules@101"
		readAgain(t, a, token, doc.Id, text+"XYZ Holdings\n", other)
		now = getCandidate(t, a, token, c.Id)
		require.Contains(t, suggestionsOf(now), "currentCompany")
		res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{"version": now.Version, "currentCompany": "XYZ Holdings Berhad"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var after api.Candidate
		res.JSON(&after)
		assert.Empty(t, suggestionsOf(after), "they decided")
	})
}

// A person's value set before this update (the audit log says a person set
// it last) is theirs too; one a CV set last is the CV's.
func TestValuesAPersonSetBeforeAreTheirs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	conn := aiConnFor(t)
	c := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", append(append([]byte{}, minimalPDF...), "% aina\n"...))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	const text = "AINA\nPenang\nAuditor | KPMG | Jan 2022 - Present\n"
	profile := cvProfile("Penang", cvJob("Auditor", "KPMG", "Jan 2022 - Present", "2022-01", true))
	readNewCV(t, a, conn, doc.Id, text, profile)
	got := getCandidate(t, a, token, c.Id)
	res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{"version": got.Version, "currentTitle": "Senior Auditor"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	// As before this update: no record of who set what.
	_, err := testutil.Current.Admin.Exec(context.Background(), `DELETE FROM candidate_field_source WHERE candidate_id = $1`, c.Id)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(context.Background(), backfillSources, tenant.ID)
	require.NoError(t, err)

	profile.Parser = "rules@99"
	profile.Location = nullable.NewNullableWithValue(api.SourcedText{Value: "George Town", Quote: "George Town"})
	readAgain(t, a, token, doc.Id, text+"George Town\n", profile)
	got = getCandidate(t, a, token, c.Id)
	assert.Equal(t, "Senior Auditor", got.CurrentTitle.MustGet(), "the audit log says a person set it last")
	assert.Equal(t, "George Town", got.Location.MustGet(), "a CV set it last: the CV keeps it up to date")
}

// backfillSources is the migration's own backfill (00291), run again for one company.
const backfillSources = `
INSERT INTO candidate_field_source (tenant_id, candidate_id, field, source)
SELECT c.tenant_id, c.id, f.field, 'person'
FROM candidate c
CROSS JOIN LATERAL (VALUES
  ('currentTitle', c.current_title), ('currentCompany', c.current_company), ('industry', c.industry),
  ('location', c.location), ('phone', c.phone), ('firstName', c.first_name), ('lastName', c.last_name)
) AS f(field, value)
JOIN LATERAL (
  SELECT a.action, a.actor_id, a.changes -> f.field ->> 'to' AS set_to
  FROM audit_log a
  WHERE a.tenant_id = c.tenant_id AND a.entity_type = 'candidate' AND a.entity_id = c.id
    AND a.action IN ('candidate.updated', 'candidate.updated_from_cv', 'candidate.filled_from_cv')
    AND a.changes ? f.field
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT 1
) AS last ON true
WHERE last.action = 'candidate.updated' AND last.actor_id LIKE 'usr\_%'
  AND last.set_to IS NOT DISTINCT FROM f.value
  AND c.tenant_id = $1
ON CONFLICT DO NOTHING`

// uploadCV uploads a CV for a candidate (made-up bytes, distinct per call).
func uploadCV(t *testing.T, a *testApp, token, candidateID, tag string) api.Document {
	t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "original", "cv.pdf", append(append([]byte{}, minimalPDF...), "% "+tag+"\n"...))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	return doc
}

// Answering what a CV says sends the candidate back with their salary: it
// is counted as shown, as every place that shows a salary (review of 1.183.0).
func TestAnsweringACVSuggestionCountsTheSalaryShown(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sameSalaryDay()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter]
	c := a.withSalary(recruiter.Token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	doc := uploadCV(t, a, recruiter.Token, c.Id, "nurul")
	const text = "NURUL HUDA\nIpoh\nAccountant | Maju Foods Bhd | 2021 - Present\n"
	profile := cvProfile("Ipoh", cvJob("Accountant", "Maju Foods Bhd", "2021 - Present", "2021", true))
	readNewCV(t, a, aiConnFor(t), doc.Id, text, profile)
	got := getCandidate(t, a, recruiter.Token, c.Id)
	res := a.request(http.MethodPatch, "/v1/candidates/"+c.Id, recruiter.Token, map[string]any{"version": got.Version, "currentTitle": "Senior Accountant"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	profile.Parser = "rules@99"
	readAgain(t, a, recruiter.Token, doc.Id, text, profile)

	shown := a.seen(owner, recruiter.ID)["candidate:"+c.Id].Count
	kept := answerSuggestion(t, a, recruiter.Token, c.Id, "currentTitle", "keep")
	require.NotNil(t, kept.Compensation, "the answer has their salary")
	assert.Equal(t, shown+1, a.seen(owner, recruiter.ID)["candidate:"+c.Id].Count, "counted as shown")
}

// A recruiter's fix on a duplicate stays theirs once it is merged into the
// candidate kept: the CV read again later does not undo it (review of 1.183.0).
func TestAFixOnAMergedDuplicateSurvivesTheCVReadAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	dup := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahman"})
	doc := uploadCV(t, a, token, dup.Id, "aina-rahman")
	const text = "AINA RAHMAN\nPenang\nAuditor | KPMG | Jan 2022 - Present\n"
	profile := cvProfile("Penang", cvJob("Auditor", "KPMG", "Jan 2022 - Present", "2022-01", true))
	readNewCV(t, a, aiConnFor(t), doc.Id, text, profile)
	got := getCandidate(t, a, token, dup.Id)
	res := a.request(http.MethodPatch, "/v1/candidates/"+dup.Id, token, map[string]any{"version": got.Version, "currentTitle": "Senior Auditor"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	keep := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahman"})
	res = a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	merged := getCandidate(t, a, token, keep.Id)
	require.Equal(t, "Senior Auditor", merged.CurrentTitle.MustGet(), "the merge fills the empty title with the duplicate's")

	profile.Parser = "rules@99" // a newer reader
	readAgain(t, a, token, doc.Id, text, profile)
	now := getCandidate(t, a, token, keep.Id)
	assert.Equal(t, "Senior Auditor", now.CurrentTitle.MustGet(), "the recruiter's fix stays")
	assert.Equal(t, "KPMG", now.CurrentCompany.MustGet(), "what the CV set is the CV's")
	assert.Equal(t, "Auditor", suggestionsOf(now)["currentTitle"].Value, "what the CV says instead is offered")
}
