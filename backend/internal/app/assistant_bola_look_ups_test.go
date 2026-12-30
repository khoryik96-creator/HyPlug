package app_test

import (
	"encoding/json"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// lookUpDesk is a small agency with something of everything Bola can look up.
type lookUpDesk struct {
	clientele
	owner      testutil.User
	dana, siti api.Candidate
	mei        api.Contact
	job        api.JobOrder
	today      time.Time
}

func newLookUpDesk(t *testing.T) lookUpDesk {
	t.Helper()
	d := lookUpDesk{clientele: newClientele(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})}
	a, rec := d.a, d.token
	d.owner = d.tenant.Users[api.RoleOwner]
	kl, err := time.LoadLocation("Asia/Kuala_Lumpur")
	require.NoError(t, err)
	d.today = time.Now().In(kl)
	post := func(path string, body map[string]any) {
		t.Helper()
		res := a.request(http.MethodPost, path, rec, body)
		require.Equal(t, http.StatusCreated, res.Status, "%s: %s", path, res.Body)
	}
	month := func(amount string) map[string]any {
		return map[string]any{"amount": amount, "currency": "MYR", "period": "month"}
	}

	d.mei = a.createContact(rec, map[string]any{"companyId": d.northwind.Id, "firstName": "Mei", "lastName": "Tan", "title": "HR Manager", "email": "mei.tan@northwind.test", "phone": "+60 12-345 6789"})
	d.job = a.createJob(rec, map[string]any{"companyId": d.northwind.Id, "title": "Finance Manager", "contactId": d.mei.Id, "location": "Shah Alam", "openings": 2, "description": "Lead the month-end close."})
	put := func(path string, body map[string]any) {
		t.Helper()
		body["expectedVersion"] = 0
		res := a.request(http.MethodPut, path, rec, body)
		require.Equal(t, http.StatusOK, res.Status, "%s: %s", path, res.Body)
	}
	put("/v1/jobs/"+d.job.Id+"/salary", map[string]any{"range": map[string]any{"min": "11000", "max": "14000", "currency": "MYR", "period": "month"}})
	d.dana = a.createCandidate(rec, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Finance Lead", "currentCompany": "Contoh Berhad", "email": "dana.lim@example.com", "phone": "+60 13-222 1111", "noticePeriod": map[string]any{"value": 2, "unit": "month"}})
	d.siti = a.createCandidate(rec, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "currentTitle": "Senior Accountant"})
	put("/v1/candidates/"+d.dana.Id+"/compensation", map[string]any{"currentSalary": month("9700.00"), "expectedSalary": map[string]any{"min": "12600", "max": nil, "currency": "MYR", "period": "month"}, "salaryNotes": nil})
	dana, siti := a.addToJob(rec, d.job.Id, d.dana.Id), a.addToJob(rec, d.job.Id, d.siti.Id)

	for _, n := range []map[string]any{
		{"subjectType": "candidate", "subjectId": d.dana.Id, "kind": "call", "body": "Dana Lim is keen. Reach her on +60 13-222 1111 or dana.lim@example.com; Mei Tan is waiting.", "outcome": "interested"},
		{"subjectType": "contact", "subjectId": d.mei.Id, "kind": "general", "body": "Mei Tan wants two CVs by Friday."},
		{"subjectType": "company", "subjectId": d.northwind.Id, "kind": "general", "body": "They open a depot in Ipoh next year."},
	} {
		post("/v1/notes", n)
	}
	start := d.today.UTC().Add(24 * time.Hour).Truncate(time.Hour)
	a.interview(http.MethodPost, "/v1/applications/"+siti.Id+"/interviews", rec, map[string]any{"title": "First interview", "startsAt": start, "durationMinutes": 45, "mode": "video", "interviewerIds": []string{d.owner.ID}}, http.StatusCreated)
	a.offer(http.MethodPost, "/v1/applications/"+siti.Id+"/offers", rec, map[string]any{"salary": month("8250.00"), "startDate": d.day(40)}, http.StatusCreated)
	placed := a.placement(http.MethodPost, "/v1/applications/"+dana.Id+"/placement", rec, map[string]any{"startDate": d.nextMonth(),
		"money": map[string]any{"salary": month("12500.00"), "feePercent": "20"}}, http.StatusCreated) // RM 30,000
	a.attached(rec, "placement", placed.Id, "Offer Dana Lim 12500.pdf", minimalPDF)
	a.attached(rec, "contact", d.mei.Id, "Mei Tan card.pdf", minimalPDF)
	a.attached(rec, "job", d.job.Id, "Panel.txt", []byte("Two rounds."))
	post("/v1/tasks", map[string]any{"title": "Send the invoice", "dueOn": d.day(3)})
	post("/v1/folders", map[string]any{"kind": "candidate", "name": "Finance leads"})
	return d
}

// day is the day n days from today, as the API writes days.
func (d lookUpDesk) day(n int) string { return d.today.AddDate(0, 0, n).Format("2006-01-02") }

// nextMonth is the first day of the next month: whoever starts then is never
// in the forecast's month of an offer made today, whatever day it is.
func (d lookUpDesk) nextMonth() string {
	return time.Date(d.today.Year(), d.today.Month()+1, 1, 0, 0, 0, 0, time.UTC).Format("2006-01-02")
}

// lookUp has the AI ask for these look-ups, six at a time, and returns what
// each gave, with everything the AI was told.
func (d lookUpDesk) lookUp(t *testing.T, token string, lines ...string) (map[string]string, string) {
	t.Helper()
	conn := aiConnFor(t)
	out, all := map[string]string{}, ""
	for len(lines) > 0 {
		now := lines[:min(6, len(lines))]
		lines = lines[len(now):]
		res := d.a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Please look into it"})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var answer api.AssistantAnswer
		res.JSON(&answer)
		aiLooksUp(t, d.a, conn, answer.Id, now...)
		asked := aiAnswers(t, d.a, conn, answer.Id, done("Done."))
		for line, text := range lookedUp(asked) {
			out[line] = text
		}
		raw, err := json.Marshal(asked)
		require.NoError(t, err)
		all += string(raw)
	}
	return out, all
}

// Everything the pages hold can be looked up, in words, with the figures of
// someone who may see them: people as labels, never a name, phone or email.
func TestBolaLooksUpEverythingInHyPlug(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	days := "from: " + d.day(-30) + " | to: " + d.day(60)
	const nw = "company: Northwind Trading Sdn Bhd"
	want := map[string][]string{
		"totals":                       {"Candidates: 2", "Companies: 3 (3 clients, 0 prospects)", "Contacts: 1 (1 active, 0 who left)", "Jobs: 1 (1 open)"},
		"client | " + nw:               {"Contacts in HyPlug: 1 (1 active)", "Open jobs: Finance Manager", "Saved of them: terms of business and benefits"},
		"clients | search: northwind":  {"Companies that match: 1", "- Northwind Trading Sdn Bhd: client; Owner: Test recruiter"},
		"terms | " + nw:                {"Fee: 23.5%; Guarantee: 77 days; Payment: 41 days after the invoice", "Placement fees with them in all: MYR 30,000 (MYR 0 paid, MYR 0 invoiced and not paid, MYR 30,000 not invoiced)"},
		"benefits | " + nw:             {"- Medical and insurance: RM 1,234 a year at panel clinics", "- Reference check: applies; Remarks: Two past managers"},
		"contacts | " + nw:             {"in HyPlug: 1 (1 active).", "HR Manager; active; email and phone saved; Owner: Test recruiter"},
		"contact | who: Mei Tan":       {"HR Manager; At: Northwind Trading Sdn Bhd", "Files on their page: 1: PDF added "},
		"jobs | status: open":          {"Jobs in HyPlug: 1 (1 open).", "- Finance Manager: At: Northwind Trading Sdn Bhd; open; Openings: 2; Where: Shah Alam"},
		"job | job: Finance Manager":   {"Salary budget: MYR 11,000 to 14,000 a month", "Candidates on it: 2 (Placed 1, Offer 1)", "Other files on its page: 1: Text added ", "Description: Lead the month-end close."},
		"candidates | search: finance": {"Candidates that match: 1", "Finance Lead at Contoh Berhad", "Notice: 2 months"},
		"candidate | who: Dana Lim":    {"Their pay: Now: MYR 12,500 a month", "- On the job: Finance Manager; At: Northwind Trading Sdn Bhd; Stage: Placed"},
		"notes | who: Dana Lim":        {"Call (interested); By: Test recruiter", "is keen. Reach her on [phone removed] or [email removed]; Contact "},
		"notes | " + nw:                {"They open a depot in Ipoh next year."},
		"emails | who: Dana Lim":       {"from HyPlug: 0."},
		"history | who: Dana Lim":      {"candidate placed; By: Test recruiter"},
		"interviews | " + days:         {": 1.", "For: Finance Manager; First interview; video; scheduled; Minutes: 45; Interviewers: Test owner"},
		"calendar | " + days:           {"(a month at a time): 1.", "First interview"},
		"offers":                       {"Offers: 1.", "draft; Pay: MYR 8,250 a month"},
		"placements | " + nw:           {"Placements: 1.", "Fee: MYR 30,000 (20%); Pay: MYR 12,500 a month; Invoice: not invoiced", "Files kept with it: 1: PDF added "},
		"performance | " + days:        {"- Test recruiter: 1 calls with candidates, 1 interviews arranged, 1 placements; Fees: MYR 30,000", "- Test owner: nothing recorded"},
		"report | " + days:             {"- Placed: 1 (50% of the stage before)", "- Test recruiter: 1; Fees: MYR 30,000"},
		"forecast":                     {"MYR 30,000 expected", "At: Northwind Trading Sdn Bhd; placed"},
		"pipeline":                     {"Candidates by stage: Offer 1, Placed 1."},
		"leads":                        {"Leads: 0."},
		"claims":                       {"The team's claims: 0."},
		"tasks":                        {"The recruiter's tasks: 0."},
		"folders | type: candidate":    {"Folders: 0."},
		"team":                         {"- Test owner: owner", "- Test recruiter: recruiter"},
	}
	found, all := d.lookUp(t, d.owner.Token, slices.Sorted(maps.Keys(want))...)
	assert.Len(t, found, len(want))
	label := regexp.MustCompile(`(Candidate|Contact) \d+`)
	for asked, says := range want {
		text := ""
		for line, got := range found {
			if line == asked || strings.Contains(asked, "who: ") && strings.HasPrefix(line, asked[:strings.Index(asked, " | ")]+" | who: ") && label.MatchString(line) {
				text = got
			}
		}
		for _, s := range says {
			assert.Contains(t, text, s, asked)
		}
	}
	for _, private := range []string{"Dana", "Siti", "Aisyah", "Mei", "345 6789", "222 1111", "dana.lim", "mei.tan", "Panel"} {
		assert.NotContains(t, all, private)
	}

	mine, _ := d.lookUp(t, d.token, "tasks", "folders")
	assert.Contains(t, mine["tasks"], "Send the invoice")
	assert.Contains(t, mine["folders"], "Finance leads")
}

// Nobody is told more through Bola than their role shows them on the pages:
// not a salary, a budget or a fee, nor what they may not open at all.
func TestBolaLooksUpNothingTheRoleDoesNotShow(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	const nw = "company: Northwind Trading Sdn Bhd"
	lines := []string{"candidate | who: Dana Lim", "candidates | search: finance", "job | job: Finance Manager", "offers", "placements | " + nw, "terms | " + nw,
		"performance", "forecast", "contacts | " + nw, "notes | who: Dana Lim", "claims", "history | who: Dana Lim"}
	figures := []string{"9,700", "12,500", "12,600", "11,000", "14,000", "8,250", "30,000", "Lead her on"}
	_, all := d.lookUp(t, d.token, lines...)
	for _, shown := range figures[1:2] {
		assert.Contains(t, all, shown, "a recruiter sees pay")
	}
	before := len(d.a.answers(d.token, "chat", "me"))
	require.Equal(t, 2, before)

	role := authz.PermissionsForRole(api.RoleRecruiter)
	drop := []api.Permission{api.PermissionCandidatesCompensationRead, api.PermissionJobsSalaryRead, api.PermissionOffersSalaryRead, api.PermissionPlacementsFeesRead, api.PermissionContactsRead, api.PermissionNotesRead}
	kept := without(role, drop...)
	kept = without(kept, api.PermissionCandidatesCompensationUpdate, api.PermissionJobsSalaryUpdate, api.PermissionOffersSalaryUpdate, api.PermissionPlacementsFeesUpdate)
	d.a.setRole(d.owner.Token, "recruiter", map[string]any{"version": 0, "permissions": kept, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Empty(t, d.a.answers(d.token, "chat", "me"), "answers made from what the role no longer shows are not shown either")

	found, all := d.lookUp(t, d.token, lines...)
	for _, hidden := range figures {
		assert.NotContains(t, all, hidden)
	}
	assert.NotContains(t, all, "HR Manager")
	assert.NotContains(t, all, "is keen")
	assert.NotContains(t, all, "Files kept with it")
	assert.Contains(t, found["contacts | "+nw], "role in HyPlug does not show this")
	assert.Contains(t, found["terms | "+nw], "Fee: 23.5%", "a client's terms are for everyone who sees the client")
	assert.Len(t, d.a.answers(d.token, "chat", "me"), 2)
}
