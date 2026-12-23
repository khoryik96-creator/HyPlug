package matching

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

var roleDay = time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

func person(id, title string, held ...HeldTitle) RolePerson {
	return RolePerson{ID: id, Title: title, Held: held, UpdatedAt: roleDay.AddDate(0, -1, 0)}
}

func orderOf(role string, near map[string]RoleMeaning, people ...RolePerson) (fits, apart []string, places map[string]RolePlace) {
	r := NewRole(role, nil)
	got := r.Place(people, roleDay)
	OrderPlaces(got, near)
	places = map[string]RolePlace{}
	for _, p := range got {
		places[p.ID] = p
		if p.Apart {
			apart = append(apart, p.ID)
		} else {
			fits = append(fits, p.ID)
		}
	}
	return fits, apart, places
}

func TestATitleIsTheRoleOnItsWords(t *testing.T) {
	for role, titles := range map[string]struct{ is, not []string }{
		"business analyst": {
			is:  []string{"Business Analyst", "Senior Business Analyst", "Business Systems Analyst", "Penganalisis Perniagaan", "IT Business Analyst (Contract)", "Analyst, Business"},
			not: []string{"Data Analyst", "Business Development Manager", "Analyst", "Head of Business", ""},
		},
		"SAP FICO consultant": {
			is:  []string{"SAP FI/CO Consultant", "SAP FICO Consultant", "Senior Consultant - SAP FICO"},
			not: []string{"SAP MM Consultant", "Finance Consultant"},
		},
		"Head of Finance": {
			is:  []string{"Head of Finance", "Finance Director", "Group Head, Finance", "Chief Financial Officer", "Pengarah Kewangan", "CFO", "Financial Controller"},
			not: []string{"Finance Executive", "Finance Manager", "Head of Sales", "Chief Executive Officer"},
		},
		"CFO":             {is: []string{"Chief Financial Officer", "Group CFO", "Finance Director"}, not: []string{"CEO", "Finance Manager", "Financial Controller"}},
		"CEO":             {is: []string{"Chief Executive Officer", "Managing Director", "Ketua Pegawai Eksekutif"}, not: []string{"Assistant to the CEO", "Chief Financial Officer", "Chief Operating Officer", "Vice President"}},
		"sales executive": {is: []string{"Sales Executive", "Sales Representative", "Eksekutif Jualan"}, not: []string{"Sales Engineer", "Sales Team Lead"}},
		"HR manager":      {is: []string{"HR Manager", "Human Resources Manager", "Pengurus Sumber Manusia"}, not: []string{"HR Intern", "Finance Manager"}},
		"accountant":      {is: []string{"Accountant", "Senior Accountant", "Akauntan"}, not: []string{"Accounts Executive", "Auditor"}},
	} {
		r := NewRole(role, nil)
		for _, title := range titles.is {
			assert.True(t, r.stands(title, "").is, "%s is a %s", title, role)
		}
		for _, title := range titles.not {
			assert.False(t, r.stands(title, "").is, "%q is no %s", title, role)
		}
	}
}

// "Find business analysts": those who are analysts now, then those who were,
// then those who only mention it; a chief executive and a head apart, with why.
func TestThoseWithTheRoleNowComeFirstAndTheFarMoreSeniorApart(t *testing.T) {
	fits, apart, places := orderOf("business analyst", nil,
		person("ceo", "Chief Executive Officer"),
		person("head", "Head of Business Analysis", HeldTitle{Title: "Business Analyst", EndYear: 2012}),
		person("mentions", "Product Specialist"),
		person("was", "IT Consultant", HeldTitle{Title: "Project Coordinator", EndYear: 2024}, HeldTitle{Title: "Business Analyst", EndYear: 2023}),
		person("senior", "Senior Business Analyst"),
		person("is", "Business Analyst"),
		person("assistant", "Business Analyst, CEO's Office"),
	)
	assert.Equal(t, []string{"is", "assistant", "senior", "was", "mentions"}, fits)
	assert.Equal(t, []string{"head", "ceo"}, apart, "the one who once was one first")
	assert.Equal(t, api.CandidateRoleFitHeldNow, places["is"].Held)
	assert.Equal(t, "until 2023", places["was"].When)
	assert.Equal(t, "Business Analyst", places["was"].Title)
	assert.Equal(t, api.CandidateRoleFitHeldMentioned, places["mentions"].Held)
	assert.Equal(t, "Far more senior", places["head"].Mismatch)
	assert.Contains(t, places["ceo"].Mismatch, "Far more senior")
	assert.Empty(t, places["is"].Mismatch)
}

// The other way round: asked for a Head of Finance, heads and CFOs come
// first and analysts are apart.
func TestAskedForAHeadTheJuniorAreApart(t *testing.T) {
	fits, apart, places := orderOf("Head of Finance", nil,
		person("analyst", "Finance Analyst"),
		person("cfo", "Chief Financial Officer"),
		person("head", "Head of Finance"),
		person("sales", "Sales Director"),
		person("manager", "Finance Manager"),
	)
	assert.Equal(t, []string{"head", "cfo", "manager"}, fits)
	assert.ElementsMatch(t, []string{"sales", "analyst"}, apart)
	assert.Equal(t, "Far more junior", places["analyst"].Mismatch)
	assert.Equal(t, "Another job function", places["sales"].Mismatch)
	assert.Equal(t, "More junior", places["manager"].Mismatch, "two levels: lower, not apart")
	assert.Equal(t, api.CandidateRoleFitHeldMentioned, places["manager"].Held, "a manager is no head")
}

// Before meaning has read the role, those only mentioning it come in the
// order their title now gives: the role's own job function first.
func TestThoseInTheRolesJobFunctionComeFirstAmongMentions(t *testing.T) {
	fits, _, _ := orderOf("Head of Finance", nil, person("other", "Programme Manager"), person("finance", "Finance Manager"), person("none", ""))
	assert.Equal(t, []string{"finance", "none", "other"}, fits)
}

// A job function that one of the search's names for the role has is no other
// one: "sales manager" OR "supply chain manager".
func TestAnyNameForTheRoleSaysItsJobFunction(t *testing.T) {
	people := []RolePerson{person("chain", "Supply Chain Manager")}
	assert.True(t, NewRole("sales manager", nil).Place(people, roleDay)[0].Apart)
	assert.False(t, NewRole("sales manager", []string{"supply chain manager"}).Place(people, roleDay)[0].Apart)
}

// A role that says no level puts no one apart for theirs.
func TestARoleWithNoLevelPutsNoOneApartForTheirs(t *testing.T) {
	fits, apart, _ := orderOf("recruiter", nil,
		person("head", "Head of Talent Acquisition"), person("is", "Senior Recruiter"), person("none", ""), person("hr", "HR Manager"))
	assert.Empty(t, apart)
	assert.Equal(t, "is", fits[0])
	assert.Len(t, fits, 4)
}

// At a bank a VP is a middle grade, not the top of the company.
func TestABanksVicePresidentIsAMiddleGrade(t *testing.T) {
	atBank := person("bank", "Vice President, Credit Risk")
	atBank.Company = "Maybank"
	elsewhere := person("elsewhere", "Vice President, Credit Risk")
	elsewhere.Company = "Northwind Trading"
	_, apart, places := orderOf("credit risk manager", nil, atBank, elsewhere)
	assert.Equal(t, []string{"elsewhere"}, apart)
	assert.Empty(t, places["bank"].Mismatch)

	fits, apart, _ := orderOf("Vice President", nil, atBank, elsewhere)
	assert.ElementsMatch(t, []string{"bank", "elsewhere"}, fits, "asked for a vice president, a bank's is one")
	assert.Empty(t, apart)
}

// Meaning orders within a place and finds the role under another name, but
// never moves someone apart into the list, nor a mention over a past holder.
func TestMeaningOrdersWithinAndFindsAnotherNameForTheRole(t *testing.T) {
	people := []RolePerson{
		person("ta", "Talent Acquisition Specialist"),
		person("was", "Office Coordinator", HeldTitle{Title: "Recruiter", EndYear: 2024}),
		person("mentions", "Events Coordinator"),
		person("weak", "Recruiter"),
		person("close", "Recruiter"),
		person("ceo", "Chief Executive Officer"),
	}
	near := map[string]RoleMeaning{
		"ta": {Score: 0.8, Now: "Talent Acquisition Specialist"}, "close": {Score: 0.95}, "weak": {Score: 0.7}, "mentions": {Score: 0.9}, "ceo": {Score: 1},
	}
	fits, _, places := orderOf("recruiter", near, people...)
	assert.Equal(t, []string{"close", "weak", "ta", "was", "mentions"}, fits[:5])
	assert.Equal(t, api.CandidateRoleFitHeldSimilar, places["ta"].Held)
	assert.Equal(t, "now", places["ta"].When)

	_, apart, _ := orderOf("business analyst", map[string]RoleMeaning{"ceo": {Score: 1, Now: "Chief Executive Officer"}}, people...)
	assert.Contains(t, apart, "ceo", "who is apart never depends on meaning")
}

// A search by meaning for a role with a level in it lowers those three or
// more levels away, no one nearer; which job function they are in is its own
// to weigh.
func TestASearchByMeaningForALevelLowersTheFarMoreSenior(t *testing.T) {
	for _, c := range []struct {
		role, title string
		factor      float64
		why         string
	}{
		{"business analyst", "Chief Executive Officer", levelFarAway, "Far more senior"},
		{"business analyst", "Finance Manager", levelThreeAway, "More senior"},
		{"head of finance", "Finance Executive", levelFarAway, "Far more junior"},
		{"business analyst", "Business Analyst", 1, ""},
		{"business analyst", "Lead Business Analyst", 1, ""},
		{"business analyst", "Sales Executive", 1, ""},
		{"recruiter", "Chief Executive Officer", 1, ""}, // no level said
		{"business analyst", "", 1, ""},
		// As people type them: in the plural, in short, two at once.
		{"business analysts", "Chief Executive Officer", levelFarAway, "Far more senior"},
		{"finance managers", "Accounts Intern", levelFarAway, "Far more junior"},
		{"sales execs", "Sales Director", levelFarAway, "Far more senior"},
		{"software engineers", "Software Engineer", 1, ""},
		{"business analysts or project managers", "Business Analyst", 1, ""},
		{"business analysts or project managers", "Project Manager", 1, ""},
		{"business analysts or project managers", "Chief Executive Officer", levelThreeAway, "More senior"},
	} {
		factor, why := LowerForLevel(c.role, c.title, "")
		assert.InDelta(t, c.factor, factor, 1e-9, "%s for %s", c.title, c.role)
		assert.Equal(t, c.why, why, "%s for %s", c.title, c.role)
	}
}
