package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// roleSearch runs a search and returns its page.
func (a *testApp) roleSearch(token string, body map[string]any) api.CandidateSearchPage {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/candidates/search", token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.CandidateSearchPage
	res.JSON(&page)
	return page
}

// jobsOf gives a candidate the jobs they had, newest first.
func (a *testApp) jobsOf(token string, c api.Candidate, jobs ...any) {
	a.t.Helper()
	res := a.request(http.MethodPut, "/v1/candidates/"+c.Id+"/history", token, map[string]any{"version": c.Version, "experience": jobs, "education": []any{}})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
}

func rankingOf(t *testing.T, page api.CandidateSearchPage) api.CandidateRanking {
	t.Helper()
	r, err := page.Ranking.Get()
	require.NoError(t, err, "ranked for a role")
	return r
}

// "Find business analysts" (1.254.8; the owner still saw heads and C-level
// people recommended): everyone found is ranked as a job's possible
// candidates are, not newest first. Those whose title now is the role come
// first, then those who held it before, then those whose CV only says it;
// people three or more levels away come after them all, with why, and are
// counted apart. The same search opened on the Candidates page pages through
// the same order, and an export has it too.
func TestASearchForARoleRanksItsPeopleAndPutsTheFarMoreSeniorApart(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	a.setRole(owner, "recruiter", map[string]any{
		"version": 0, "permissions": append(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesExport), "candidateScope": "own", "jobCandidates": false,
	}, http.StatusOK)
	aiConn := aiConnFor(t)
	add := func(first, title, cv string, held ...any) api.Candidate {
		body := map[string]any{"firstName": first, "lastName": "Lim", "currentCompany": "Northwind Trading"}
		if title != "" {
			body["currentTitle"] = title
		}
		c := a.createCandidate(token, body)
		if len(held) > 0 {
			a.jobsOf(token, c, held...)
		}
		if cv != "" {
			withCV(t, a, aiConn, token, c.Id, cv)
		}
		return c
	}
	// Oldest first: the far more senior are the newest, who came first before.
	add("Dana", "Business Analyst", "Gathers requirements and runs UAT.")
	add("Notitle", "", "Business analyst for an insurer.", job("Business Analyst", "Contoh Logistik", "2021", nil, true))
	add("Mentions", "Office Administrator", "Arranged workshops for the business analyst team.")
	add("Was", "Product Owner", "Writes user stories; business analyst before.",
		job("Product Owner", "Northwind Trading", "2023", nil, true), job("Business Analyst", "Contoh Logistik", "2017", "2023-02", false))
	add("Farah", "Senior Business Analyst", "Leads workshops.")
	add("Head", "Head of Business Analysis", "Heads forty people.", job("Head of Business Analysis", "Northwind Trading", "2015", nil, true), job("Business Analyst", "Contoh Logistik", "2005", "2010", false))
	add("Ceo", "Chief Executive Officer", "Early in the career a business analyst.")
	hidden := a.createCandidate(owner, map[string]any{"firstName": "Hidden", "lastName": "Tan", "currentTitle": "Business Analyst"})

	page := a.roleSearch(token, map[string]any{"boolean": `"business analyst" OR "business analysis"`, "role": "Business Analysts", "limit": 51})
	assert.Equal(t, []string{"Dana", "Notitle", "Farah", "Was", "Mentions", "Head", "Ceo"}, names(page))
	r := rankingOf(t, page)
	assert.Equal(t, api.CandidateRanking{Role: "Business Analyst", Fits: 5, Apart: 2, Meaning: r.Meaning}, r)
	assert.NotEqual(t, api.CandidateRankingMeaningReady, r.Meaning, "ordered without waiting for the words to be read by meaning")
	fit := map[string]api.CandidateRoleFit{}
	for _, h := range page.Items {
		fit[strings.Fields(h.Candidate.FullName)[0]] = h.Fit.MustGet()
		assert.NotEqual(t, hidden.Id, h.Candidate.Id, "never someone they may not see")
	}
	assert.Equal(t, api.CandidateRoleFitHeldNow, *fit["Dana"].Held)
	assert.Equal(t, api.CandidateRoleFitHeldNow, *fit["Notitle"].Held, "no title on the profile: their current job's")
	assert.Equal(t, api.CandidateRoleFitHeldPast, *fit["Was"].Held)
	assert.Equal(t, "until 2023", *fit["Was"].When)
	assert.Equal(t, api.CandidateRoleFitHeldMentioned, *fit["Mentions"].Held)
	assert.False(t, fit["Mentions"].Apart)
	assert.True(t, fit["Ceo"].Apart)
	assert.Contains(t, *fit["Ceo"].Mismatch, "Far more senior")
	assert.Equal(t, "Far more senior", *fit["Head"].Mismatch)

	// Pages of the same order (the Candidates page).
	var paged []string
	body := map[string]any{"boolean": `"business analyst" OR "business analysis"`, "role": "business analyst", "limit": 3, "sort": "name"}
	for {
		p := a.roleSearch(token, body)
		paged = append(paged, names(p)...)
		next, err := p.NextOffset.Get()
		if err != nil {
			break
		}
		body["offset"] = next
	}
	assert.Equal(t, names(page), paged)

	// Its export too.
	res := a.request(http.MethodPost, "/v1/candidates/export", token, map[string]any{"format": "csv", "search": map[string]any{"boolean": `"business analyst" OR "business analysis"`, "role": "business analyst"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var rows []string
	for _, line := range strings.Split(strings.TrimSpace(string(res.Body)), "\n")[1:] {
		rows = append(rows, strings.Fields(line)[0])
	}
	assert.Equal(t, names(page), rows)

	// Without a role, newest first as ever.
	plain := a.roleSearch(token, map[string]any{"boolean": `"business analyst" OR "business analysis"`})
	assert.Equal(t, []string{"Ceo", "Head", "Farah", "Was", "Mentions", "Notitle", "Dana"}, names(plain))
	assert.True(t, plain.Ranking.IsNull() || !plain.Ranking.IsSpecified())
	assert.False(t, plain.Items[0].Fit.IsSpecified() && !plain.Items[0].Fit.IsNull())

	// Nothing of the search is written to the audit log.
	var entries string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT coalesce(string_agg(action || ' ' || changes::text, ' | '), '') FROM audit_log WHERE tenant_id = $1 AND action LIKE 'candidate.export%'`, tenant.ID).Scan(&entries))
	assert.Contains(t, entries, "candidate.exported")
	assert.NotContains(t, strings.ToLower(entries), "analyst")
}

// Bola's search leaves the role to the server when the AI wrote none, or is
// off: it is read from the boolean when it plainly has one ("business
// analyst*"), and nothing is ranked or put apart when it has none
// ("snowflake").
func TestARoleLeftOutIsReadFromTheBoolean(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for _, title := range []string{"Head of Finance", "Finance Analyst (Snowflake)", "Finance Director", "Chief Financial Officer (Snowflake)"} {
		a.createCandidate(token, map[string]any{"firstName": strings.ReplaceAll(title, " ", "-"), "currentTitle": title})
	}
	page := a.roleSearch(token, map[string]any{"boolean": "head* finance", "findRole": true})
	assert.Equal(t, "head of finance", rankingOf(t, page).Role)

	page = a.roleSearch(token, map[string]any{"boolean": `"head of finance" OR "finance director" OR (finance AND snowflake) OR "chief financial officer"`, "findRole": true})
	r := rankingOf(t, page)
	assert.Equal(t, "head of finance", r.Role)
	assert.Equal(t, []string{"Finance-Analyst-(Snowflake)"}, names(page)[r.Fits:], "asked for a head: the analyst is apart")
	assert.Equal(t, "Far more junior", *page.Items[r.Fits].Fit.MustGet().Mismatch)

	page = a.roleSearch(token, map[string]any{"boolean": "snowflake", "findRole": true})
	assert.True(t, page.Ranking.IsNull() || !page.Ranking.IsSpecified(), "no role: newest first")
	assert.Equal(t, []string{"Chief-Financial-Officer-(Snowflake)", "Finance-Analyst-(Snowflake)"}, names(page))
}

// Titles are read as recruiters write them: short forms ("Sr. BA", "sales
// exec"), supervisors before their managers, a sales team's back office not
// among those who sell, a job title that starts with a word an answer
// without a role does ("talent acquisition"), and a role that is no job
// title at all left to the boolean's own.
func TestASearchReadsTitlesAsRecruitersWriteThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for _, title := range []string{
		"Sr. BA", "Jr BA", "Production Supervisor", "Production Manager", "Eksekutif Jualan", "Sales Exec", "Sales Coordinator", "Head of Sales",
		"Talent Acquisition Specialist", "Chief People Officer",
	} { // oldest first
		a.createCandidate(token, map[string]any{"firstName": strings.ReplaceAll(title, " ", "-"), "currentTitle": title, "tags": []string{"roadshow"}})
	}
	for _, c := range []struct {
		role  string
		now   []string // those whose job it is, best first
		apart []string // some of those far from it
	}{
		{"business analysts", []string{"Jr-BA", "Sr.-BA"}, []string{"Head-of-Sales", "Production-Manager"}},
		{"production supervisor", []string{"Production-Supervisor"}, []string{"Head-of-Sales"}},
		{"sales exec", []string{"Sales-Exec", "Eksekutif-Jualan"}, []string{"Head-of-Sales", "Production-Manager"}},
		{"talent acquisition specialist", []string{"Talent-Acquisition-Specialist"}, []string{"Chief-People-Officer"}},
	} {
		page := a.roleSearch(token, map[string]any{"boolean": "roadshow", "role": c.role})
		r := rankingOf(t, page)
		var now []string
		for i, name := range names(page) {
			if *page.Items[i].Fit.MustGet().Held == api.CandidateRoleFitHeldNow {
				now = append(now, name)
			}
		}
		assert.Equal(t, c.now, now, c.role)
		assert.Equal(t, c.now, names(page)[:len(c.now)], "%s: before everyone else", c.role)
		assert.Subset(t, names(page)[r.Fits:], c.apart, c.role)
	}

	page := a.roleSearch(token, map[string]any{"boolean": `"sales exec" OR "sales coordinator"`, "role": "any candidates"})
	assert.Equal(t, "sales exec", rankingOf(t, page).Role, "the role given is no job title: read from the boolean")
}

// Two jobs asked for in one search: no one who does either is far from the
// role, and those who do them come in turn, so both are at the top.
func TestTwoJobsInOneSearchAreBothAtTheTop(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for _, title := range []string{"Accountant", "Chief Executive Officer", "Finance Manager", "Accounting Intern", "Finance Mgr", "Finance Manager"} { // oldest first
		a.createCandidate(token, map[string]any{"firstName": strings.ReplaceAll(title, " ", "-"), "currentTitle": title, "tags": []string{"accountant", "finance manager"}})
	}
	for _, body := range []map[string]any{
		{"boolean": `accountant OR "finance manager"`, "role": "accountants and finance managers"},
		{"boolean": `accountant OR "finance manager"`, "role": "accountant"}, // one of them left out by the AI
		{"boolean": `accountant OR "finance manager"`, "findRole": true},     // both
	} {
		page := a.roleSearch(token, body)
		r := rankingOf(t, page)
		assert.Equal(t, "accountant or finance manager", r.Role)
		assert.Equal(t, []string{"Accountant", "Finance-Manager", "Finance-Mgr", "Finance-Manager"}, names(page)[:4])
		assert.Equal(t, []string{"Chief-Executive-Officer"}, names(page)[r.Fits:], "%v", body)
	}

	// A title they must have as well is no second job: finance managers who were accountants.
	page := a.roleSearch(token, map[string]any{"boolean": `"finance manager" AND accountant`, "role": "finance manager"})
	r := rankingOf(t, page)
	assert.Equal(t, "finance manager", r.Role)
	assert.Equal(t, []string{"Finance-Manager", "Finance-Mgr", "Finance-Manager"}, names(page)[:r.Fits])
	assert.Subset(t, names(page)[r.Fits:], []string{"Accountant", "Accounting-Intern", "Chief-Executive-Officer"})
}

// When everyone found is far from the role, they are still given: none fits,
// all apart, with why.
func TestEveryoneApartIsStillGiven(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for _, title := range []string{"Chief Executive Officer", "Managing Director"} {
		a.createCandidate(token, map[string]any{"firstName": "Mei", "currentTitle": title, "tags": []string{"payroll analyst"}})
	}
	page := a.roleSearch(token, map[string]any{"boolean": `"payroll analyst"`, "findRole": true})
	r := rankingOf(t, page)
	assert.Equal(t, 0, r.Fits)
	assert.Equal(t, 2, r.Apart)
	require.Len(t, page.Items, 2)
	for _, h := range page.Items {
		assert.Contains(t, *h.Fit.MustGet().Mismatch, "Far more senior")
	}
}

// The role's words are read by meaning in a moment; then those found near it
// come closer, and someone doing it now under another name is known for it.
// Who is apart does not change.
func TestMeaningPutsThoseOfARoleInACloserOrder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnFor(t)
	a.createCandidate(token, map[string]any{"firstName": "Aina", "currentTitle": "Talent Acquisition Partner", "tags": []string{"roadshow"}})
	a.createCandidate(token, map[string]any{"firstName": "Payroll", "currentTitle": "Payroll Coordinator", "tags": []string{"roadshow"}})
	a.createCandidate(token, map[string]any{"firstName": "Dana", "currentTitle": "Recruiter", "tags": []string{"roadshow"}})
	a.request(http.MethodGet, "/v1/meaning/status", token, nil)
	require.Equal(t, 3, readByMeaning(t, a, aiConn, tenant.ID))

	body := map[string]any{"boolean": "roadshow", "role": "recruiter"}
	page := a.roleSearch(token, body)
	assert.Equal(t, api.CandidateRankingMeaningReading, rankingOf(t, page).Meaning)
	assert.Equal(t, []string{"Dana", "Payroll", "Aina"}, names(page), "by title and job function at once, then the newest")
	asked, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("recruiter"), Family: str("recruitment")})
	require.True(t, ok)
	assert.Equal(t, "recruiter", asked.Body, "read as the same words typed in a search by meaning")

	page = a.roleSearch(token, body)
	assert.Equal(t, api.CandidateRankingMeaningReady, rankingOf(t, page).Meaning)
	assert.Equal(t, []string{"Dana", "Aina", "Payroll"}, names(page))
	aina := page.Items[1].Fit.MustGet()
	assert.Equal(t, api.CandidateRoleFitHeldSimilar, *aina.Held)
	assert.Equal(t, "Talent Acquisition Partner", *aina.Title)
}

// On the Candidates page, a search by meaning typed as a role with a level in
// it ("business analyst") puts people far more senior lower, and says why; a
// role at any level ("business") leaves the order as it is.
func TestASearchByMeaningForALevelPutsTheFarMoreSeniorLower(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnFor(t)
	a.createCandidate(token, map[string]any{"firstName": "Dana", "currentTitle": "Business Analyst, Trading Systems"})
	a.createCandidate(token, map[string]any{"firstName": "Head", "currentTitle": "Head of Business"})
	a.request(http.MethodGet, "/v1/meaning/status", token, nil)
	require.Equal(t, 2, readByMeaning(t, a, aiConn, tenant.ID))
	search := func(words string, u api.MeaningUnderstood) api.CandidateSearchPage {
		a.roleSearch(token, map[string]any{"meaning": words})
		_, ok := readSearch(t, a, aiConn, tenant.ID, u)
		require.True(t, ok)
		return a.roleSearch(token, map[string]any{"meaning": words})
	}
	page := search("business", api.MeaningUnderstood{Role: str("business")})
	require.Equal(t, []string{"Head", "Dana"}, names(page), "at any level: the closest first")
	for _, h := range page.Items {
		assert.True(t, h.Fit.IsNull() || !h.Fit.IsSpecified(), "no level said: no one lower for theirs")
	}

	page = search("business analyst", api.MeaningUnderstood{Role: str("business analyst")})
	require.Equal(t, []string{"Dana", "Head"}, names(page))
	assert.True(t, page.Items[0].Fit.IsNull() || !page.Items[0].Fit.IsSpecified())
	assert.Equal(t, "Far more senior", *page.Items[1].Fit.MustGet().Mismatch)
	assert.False(t, page.Items[1].Fit.MustGet().Apart, "lower, not apart")

	page = search("business analysts", api.MeaningUnderstood{Role: str("business analysts")})
	assert.Equal(t, "Far more senior", *page.Items[1].Fit.MustGet().Mismatch, "typed in the plural too")
}

// The AI candidate search reads only the first few of those its boolean
// finds: with no job description, the best for the job title the boolean
// plainly has, not the newest (a chief executive who mentions the title).
func TestTheAICandidateSearchReadsTheBestForTheRoleFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for _, title := range []string{"Business Analyst", "Senior Business Analyst", "Product Owner", "Head of Business Analysis", "Chief Executive Officer"} { // oldest first
		c := a.createCandidate(token, map[string]any{"firstName": "Mei", "currentTitle": title})
		withCV(t, a, aiConn, token, c.Id, "Worked as a business analyst.")
	}
	res := a.request(http.MethodPost, "/v1/talent-searches", token, map[string]any{"search": map[string]any{"boolean": `"business analyst"`}, "rank": 3})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var search api.TalentSearch
	res.JSON(&search)
	var asked api.TalentRankJob
	require.NoError(t, json.Unmarshal(claimAIJobWhere(t, aiConn, "searchId", search.Id).Payload, &asked))
	require.Len(t, asked.Candidates, 3)
	for i, title := range []string{"Business Analyst", "Senior Business Analyst", "Product Owner"} {
		assert.Contains(t, asked.Candidates[i].Profile, "Current title: "+title)
	}
}
