package assistant

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// searchDoor finds as many as its answers say, one after another (the last
// again and again), each as a page of that many of whom Siti Aisyah is one;
// past 25 or 100 it goes on. It keeps what it was asked.
type searchDoor struct {
	found []int
	asked []string
	takes time.Duration // how long a page takes it
}

func (d *searchDoor) page(asked string, limit int, into any) error {
	d.asked = append(d.asked, asked)
	time.Sleep(d.takes)
	n := d.found[min(len(d.asked), len(d.found))-1]
	one := map[string]any{"id": siti, "fullName": "Siti Aisyah", "candidate": map[string]any{"id": siti, "fullName": "Siti Aisyah"}}
	page := map[string]any{"items": slices.Repeat([]map[string]any{one}, min(n, limit))}
	if n > limit {
		page["nextCursor"] = "on"
	}
	raw, err := json.Marshal(page)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, into)
}

func (d *searchDoor) Get(_ context.Context, _ authz.Principal, path string, q url.Values, into any) error {
	switch into := into.(type) {
	case *api.FieldSettings:
		into.Lists = []api.FieldList{{Name: "industry", Options: []api.FieldOption{{Key: "hr", Label: "HR"}}},
			{Name: "contact_role", Options: []api.FieldOption{{Key: "hiring_manager", Label: "Hiring manager"}, {Key: "people", Label: "HR"}}}}
		return nil
	case *api.FolderList:
		into.Items = []api.Folder{{Id: "fld_1", Name: "Finance leads"}, {Id: "fld_2", Name: "Finance leads, Penang"}, {Id: "fld_3", Name: "Night shift"}}
		return nil
	case *api.UserList:
		into.Items = []api.UserSummary{{Id: "usr_ben", Name: "Ben Tan"}}
		return nil
	}
	limit := 25
	if q.Get("limit") == pageSize {
		limit = 100
	}
	return d.page(path+"?"+q.Encode(), limit, into)
}

func (d *searchDoor) Search(_ context.Context, _ authz.Principal, _ string, by, into any) error {
	raw, err := json.Marshal(by)
	if err != nil {
		return err
	}
	return d.page(string(raw), *by.(api.CandidateSearch).Limit, into)
}

func (d *searchDoor) Counts(_ context.Context, _ authz.Principal, path string, by any) ([]int, error) {
	raw, err := json.Marshal(by)
	d.asked = append(d.asked, path+" "+string(raw))
	return []int{0}, err // as for what the list does not count
}

// What the AI asks for reaches the lists' own searches as their pages send
// it: each part as the filter it is, never as a name to look for.
func TestALookUpSearchesAsTheListsDo(t *testing.T) {
	for line, want := range map[string]string{
		"candidates | search: finance lead":                               `{"q":"finance lead"}`,
		"candidates | finance":                                            `{"q":"finance"}`,
		"candidates | skill: Python, SQL":                                 `{"skills":["Python","SQL"]}`,
		`candidates | cv: "night shift" AND NOT intern | place: Penang`:   `{"boolean":"\"night shift\" AND NOT intern","location":"Penang"}`,
		"candidates | tag: Night shift | owner: nobody":                   `{"owners":["none"],"tags":["Night shift"]}`,
		"candidates | availability: not looking | notice: 30 days":        `{"availability":["not_looking"],"noticeMaxDays":30}`,
		"candidates | expects: RM8,000 a month":                           `{"expectedSalaryMax":{"amount":"8000","currency":"MYR"}}`,
		"candidates | expects: 8.5k SGD | folder: finance leads":          `{"expectedSalaryMax":{"amount":"8500","currency":"SGD"},"folderId":"fld_1"}`,
		"candidates | quiet: 90 | owner: Ben | folder: penang":            `{"folderId":"fld_2","owners":["usr_ben"],"quietDays":90}`,
		"clients | search: Northwind | owner: me":                         "/v1/companies?limit=25&owner=user_1&q=Northwind",
		"clients | industry: logistics OR shipping | place: Johor Bahru":  "/v1/companies?boolean=(logistics OR shipping) (Johor Bahru)&limit=25",
		"clients | type: client | quiet: 60 days | folder: Night":         "/v1/companies?folder=fld_3&limit=25&quietDays=60&type=client",
		"contacts | role: hr | status: active":                            "/v1/contacts?limit=25&role=people&status=active",
		"contacts | search: payroll | role: Hiring Manager | owner: mine": "/v1/contacts?limit=25&owner=user_1&q=payroll&role=hiring_manager",
	} {
		door := &searchDoor{found: []int{1}}
		got := lookerFor(api.RoleOwner, door).read(t.Context(), line)
		require.Len(t, door.asked, 1, "%s: %s", line, got)
		asked, err := url.QueryUnescape(door.asked[0])
		require.NoError(t, err)
		if strings.HasPrefix(line, "candidates") {
			var by map[string]any
			require.NoError(t, json.Unmarshal([]byte(door.asked[0]), &by))
			assert.InDelta(t, 25, by["limit"], 0, line)
			assert.Equal(t, true, by["includeSalary"], line)
			delete(by, "limit")
			delete(by, "includeSalary")
			raw, err := json.Marshal(by)
			require.NoError(t, err)
			asked = string(raw)
		}
		assert.Equal(t, want, asked, line)
		looked := "" // where, when it was not in all there is of them
		for part, where := range map[string]string{`{"q":`: "in their name, job title or company", `{"skills":`: "among their skills"} {
			if strings.HasPrefix(want, part) {
				looked = " (looked for " + where + " only; cv: looks in their whole CV and profile)"
			}
		}
		assert.Contains(t, got, " match: 1"+looked+"\n", line)
	}
}

// Who has it in no job title or skill is looked for in the CVs as well, and
// the answer says so; found nowhere, it says where HyPlug looked.
func TestASearchThatFindsNobodyLooksFurther(t *testing.T) {
	for _, c := range []struct {
		line, second, says, none string
	}{
		{"candidates | skill: Python", `{"includeSalary":true,"limit":25,"q":"Python","qInCvs":true}`,
			"None has it among their skills. Candidates who have it in their CV or elsewhere on their profile: 2\n", "No candidate in HyPlug matches that, neither among their skills nor anywhere in their CV or profile. "},
		{"candidates | search: welder | place: Ipoh", `{"includeSalary":true,"limit":25,"location":"Ipoh","q":"welder","qInCvs":true}`,
			"None has it in their name, job title or company. Candidates who have it in their CV or elsewhere on their profile: 2\n", "No candidate in HyPlug matches that, neither in their name, job title or company nor anywhere in their CV or profile. "},
		{"clients | search: cold storage", `/v1/companies?boolean="cold" "storage"&limit=25`,
			"None has it in its name or website. Companies that have it in their industry, town or what is written about them: 2\n", "No company in HyPlug matches that, by its name, website, industry, town or what is written about it. "},
	} {
		door := &searchDoor{found: []int{0, 2}}
		got := lookerFor(api.RoleOwner, door).read(t.Context(), c.line)
		assert.True(t, strings.HasPrefix(got, c.says), "%s: %s", c.line, got)
		require.Len(t, door.asked, 2, c.line)
		second, err := url.QueryUnescape(door.asked[1])
		require.NoError(t, err)
		assert.Equal(t, c.second, second)
		assert.True(t, strings.HasPrefix(lookerFor(api.RoleOwner, &searchDoor{found: []int{0}}).read(t.Context(), c.line), c.none), c.line)
	}
	for line, says := range map[string]string{
		"candidates | place: Ipoh":        "No candidate in HyPlug matches all of that. ",
		"candidates | cv: welder":         "No candidate in HyPlug matches all of that. ",
		"contacts | search: payroll":      "No contact in HyPlug matches that, by their name, email or job title. ",
		"jobs | job: welder | town: Ipoh": "No such jobs in HyPlug, by their title, place and client's name.",
		"jobs | status: filled":           "No such jobs in HyPlug.",
	} {
		door := &searchDoor{found: []int{0}}
		got := lookerFor(api.RoleOwner, door).read(t.Context(), line)
		assert.True(t, strings.HasPrefix(got, says), "%s: %s", line, got)
		assert.Len(t, door.asked, 1, line)
	}
}

// What cannot be searched for is said in words, before anything is asked.
func TestASearchHyPlugCannotMakeSaysWhy(t *testing.T) {
	for line, says := range map[string]string{
		"candidates":                           "Say whom to look for: ",
		"candidates | job: Finance Manager":    `(This look-up takes no "job": what follows is not narrowed by it.)` + "\nSay whom to look for: ",
		"candidates | expects: 8000":           `Write the most they may expect a month as MYR 8000 (expects was "8000").`,
		"candidates | expects: MYR 96k a year": `Write the most they may expect a month as MYR 8000 (expects was "MYR 96k a year").`,
		"candidates | notice: soon":            `Write notice as a number of days (it was "soon").`,
		"clients | quiet: 0":                   `Write quiet as a number of days (it was "0").`,
		"candidates | folder: finance":         `No one folder of this kind is called "finance". Those the recruiter has: Finance leads; Finance leads, Penang; Night shift.`,
		"contacts | role: payroll":             `"payroll" is no role in hiring HyPlug has. Those there are: Hiring manager, HR. Or search: a job title.`,
		"contacts":                             "Say of which client (company: their name), or whom to look for ",
	} {
		door := &searchDoor{found: []int{1}}
		assert.True(t, strings.HasPrefix(lookerFor(api.RoleOwner, door).read(t.Context(), line), says), "%s: %s", line, lookerFor(api.RoleOwner, door).read(t.Context(), line))
		assert.Empty(t, door.asked, line)
	}
	assert.Equal(t, lookUpNoRights, lookerFor(api.RoleSourcer, &searchDoor{found: []int{1}}).read(t.Context(), "candidates | expects: MYR 8000"), "pay is not theirs to search by")
	assert.True(t, strings.HasPrefix(lookerFor(api.RoleOwner, &searchDoor{found: []int{3}}).read(t.Context(), "clients | on: a job | search: Northwind"),
		`(This look-up takes no "on": what follows is not narrowed by it.)`+"\nCompanies that match: 3\n"))
}

// A list is counted by reading on, but not for ever, and only those shown
// are read with their pay: each is a line in the log of who was shown one. A
// search by what they expect shows it of all it finds, so it is not read on.
func TestALongListIsCountedWithoutAnyonesPay(t *testing.T) {
	for line, counted := range map[string]bool{"candidates | search: finance": false, "candidates | tag: Night shift": true, "contacts | search: baker": false, "clients | type: prospect": true} {
		door := &searchDoor{found: []int{5000}}
		got := lookerFor(api.RoleOwner, door).read(t.Context(), line)
		assert.Contains(t, got, " that match: more than 1,025", line)
		if first := door.asked[0]; strings.HasPrefix(line, "candidates") {
			assert.Contains(t, first, "includeSalary", line)
		}
		assert.Equal(t, counted, strings.Contains(door.asked[1], "/counts "), "%s: HyPlug's own counting first, where it counts", line)
		assert.Len(t, door.asked, 1+pagesRead+map[bool]int{true: 1}[counted], line)
		for _, more := range door.asked[1:] {
			assert.NotContains(t, more, "includeSalary", line)
			assert.Regexp(t, `finance|Night shift|baker|prospect`, more)
		}
	}
	door := &searchDoor{found: []int{5000}}
	assert.Contains(t, lookerFor(api.RoleOwner, door).read(t.Context(), "candidates | expects: MYR 8000"), "Candidates that match: more than 25\n")
	assert.Len(t, door.asked, 1)
}

// Among very many people a page takes a while (0.3 seconds with 20,000 who
// match): the answer does not wait for the last of them.
func TestALongListIsNotCountedForLong(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		got := lookerFor(api.RoleOwner, &searchDoor{found: []int{5000}, takes: 400 * time.Millisecond}).read(t.Context(), "candidates | cv: month-end closing")
		assert.Contains(t, got, "Candidates that match: more than 425\n")
		assert.Equal(t, 2*time.Second, time.Since(start), "the first page, and four more")
	})
}

// What tells of notes, or of someone's pay, is only for who may read them:
// also an answer that says no more than who was not in touch for long.
func TestASearchNeedsWhatItTellsOf(t *testing.T) {
	needs := func(line string) []string {
		l := lookerFor(api.RoleOwner, &searchDoor{found: []int{1}})
		require.Contains(t, l.read(t.Context(), line), " match: 1\n")
		return l.needed()
	}
	assert.ElementsMatch(t, []string{"candidates:read", "candidates.compensation:read", "notes:read"}, needs("candidates | quiet: 90"))
	assert.ElementsMatch(t, []string{"companies:read", "notes:read"}, needs("clients | quiet: 90"))
	assert.ElementsMatch(t, []string{"contacts:read", "notes:read"}, needs("contacts | quiet: 90"))
	assert.ElementsMatch(t, []string{"companies:read"}, needs("clients | search: Northwind"))
}

// The people at one client can be looked through as those everywhere can,
// and are still counted in all.
func TestTheContactsOfAClientAreNarrowed(t *testing.T) {
	is := func(id, name, title, role string, status api.ContactStatus) api.ContactSummary {
		var c api.ContactSummary
		raw, err := json.Marshal(map[string]any{"id": id, "fullName": name, "title": title, "role": role, "status": status, "companyName": "Contoh Berhad"})
		require.NoError(t, err)
		require.NoError(t, json.Unmarshal(raw, &c))
		return c
	}
	door := someDoor{api.Company{Id: contoh, Name: "Contoh Berhad"},
		api.ContactPage{Items: []api.ContactSummary{is(meiTan, "Mei Tan", "HR Manager", "people", "active"), is("cont_01jbz6w0m0k8q9x2r3s4t5v6wa", "Christopher Goh", "Director", "hiring_manager", "left"), is("cont_01jbz6w0m0k8q9x2r3s4t5v6wb", "Aina Yusof", "Payroll Lead", "people", "left")}},
		api.FieldSettings{Lists: []api.FieldList{{Name: "contact_role", Options: []api.FieldOption{{Key: "people", Label: "HR"}, {Key: "hiring_manager", Label: "Hiring manager"}}}}}}
	for with, n := range map[string]int{"search: hr": 1, "search: payroll lead": 1, "search: manager": 2, "role: HR": 2, "status: left": 2, "role: HR | status: left": 1, "search: welder": 0} {
		got := lookerFor(api.RoleOwner, door).read(t.Context(), "contacts | company: "+contoh+" | "+with)
		first, _, _ := strings.Cut(got, "\n")
		assert.Equal(t, fmt.Sprintf("Contacts at Contoh Berhad in HyPlug: 3 (1 active, 2 left). Of them that match (a search looks in their name, job title and role in hiring): %d.", n), first, with)
		assert.Equal(t, n, strings.Count(got, "\n- "), with)
	}
	assert.Equal(t, 3, strings.Count(lookerFor(api.RoleOwner, door).read(t.Context(), "contacts | company: "+contoh), "\n- "))
}
