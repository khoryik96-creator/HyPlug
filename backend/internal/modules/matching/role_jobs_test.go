package matching

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// A job word any job has says its own kind: a supervisor is no manager, a
// sales admin sells nothing, an intern is no analyst yet. Short forms and
// Malay count as the words they stand for.
func TestAJobWordSaysWhichJob(t *testing.T) {
	for role, titles := range map[string]struct{ is, not []string }{
		"production supervisor": {
			is:  []string{"Production Supervisor", "Senior Production Supervisor", "Penyelia Pengeluaran", "Production Spv", "Supervisor, Production", "Production Team Leader"},
			not: []string{"Production Manager", "Assistant Production Manager", "Production Executive", "Warehouse Supervisor", "Production Engineer"},
		},
		"warehouse supervisor": {is: []string{"Warehouse Supervisor", "Penyelia Gudang"}, not: []string{"Warehouse Manager", "Warehouse Assistant"}},
		"site supervisor":      {is: []string{"Site Supervisor", "Penyelia Tapak"}, not: []string{"Site Manager", "Site Engineer"}},
		"HR supervisor":        {is: []string{"HR Supervisor", "Human Resources Supervisor"}, not: []string{"HR Manager", "HR Executive"}},
		"finance manager":      {is: []string{"Finance Manager", "Pengurus Kewangan", "Finance Mgr", "Financial Controller", "Assistant Finance Manager"}, not: []string{"Finance Supervisor", "Finance Executive"}},
		"sales executive": {
			is:  []string{"Sales Exec", "Sr. Sales Exec", "Sales Representative", "Sales Rep", "Eksekutif Jualan", "Sales & Marketing Executive", "Sales Specialist"},
			not: []string{"Sales Admin", "Sales Administrator", "Sales Coordinator", "Sales Support Officer", "Sales Support Executive", "Sales Assistant", "Pembantu Jualan", "Sales Manager", "Sales Engineer"},
		},
		"sales exec":        {is: []string{"Sales Executive", "Eksekutif Jualan"}, not: []string{"Sales Manager", "Sales Coordinator"}},
		"sales coordinator": {is: []string{"Sales Coordinator", "Sales Admin", "Sales Support Executive"}, not: []string{"Sales Executive", "Sales Representative"}},
		"sales manager":     {is: []string{"Sales Manager", "Assistant Sales Manager", "Regional Sales Manager"}, not: []string{"Sales Support Manager", "Sales Admin Manager", "Sales Executive"}},
		// In HR, projects or purchasing, an admin or a coordinator does the job itself.
		"HR executive":           {is: []string{"HR Exec", "HR & Admin Executive", "HR Officer", "HR Coordinator", "Eksekutif Sumber Manusia"}, not: []string{"HR Manager", "HR Intern"}},
		"project executive":      {is: []string{"Project Executive", "Project Coordinator"}, not: []string{"Project Manager"}},
		"business analyst":       {is: []string{"BA", "Sr. BA", "Jr BA", "IT BA", "BA (Contract)", "Lead Business Analyst"}, not: []string{"Business Analyst Intern", "Business Analyst Manager", "Head, Business Analyst", "MBA Graduate"}},
		"HR business partner":    {is: []string{"HRBP", "Senior HRBP", "Human Resources Business Partner"}, not: []string{"Business Partner, Finance"}},
		"project manager":        {is: []string{"PM", "Sr PM", "IT Project Manager", "Pengurus Projek"}, not: []string{"SAP PM Consultant", "Project Coordinator"}},
		"chief accountant":       {is: []string{"Chief Accountant"}, not: []string{"Accountant", "Accounts Manager"}},
		"nurse manager":          {is: []string{"Nurse Manager"}, not: []string{"Staff Nurse"}},
		"nurse":                  {is: []string{"Staff Nurse", "Jururawat"}, not: []string{"Nurse Manager"}},
		"staff nurse":            {is: []string{"Staff Nurse", "Senior Staff Nurse", "Jururawat Terlatih"}, not: []string{"Nurse Manager", "Director of Nursing"}},
		"marketing intern":       {is: []string{"Marketing Intern", "Intern, Marketing"}, not: []string{"Marketing Executive", "Marketing Director"}},
		"HR":                     {is: []string{"HR Manager", "HR Executive", "Head of HR"}, not: []string{"Finance Manager"}},
		"database administrator": {is: []string{"Database Administrator", "DBA", "Senior Database Admin"}, not: []string{"System Administrator"}},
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

// Asked for supervisors, those titled so come before the managers above them.
func TestSupervisorsComeBeforeTheirManagers(t *testing.T) {
	near := map[string]RoleMeaning{"m1": {Score: 0.95, Now: "Production Manager"}, "m2": {Score: 0.9, Now: "Production Manager"}, "s2": {Score: 0.4}}
	fits, _, places := orderOf("production supervisor", near,
		person("m1", "Production Manager"), person("m2", "Production Manager"), person("s1", "Production Supervisor"), person("s2", "Penyelia Pengeluaran"))
	assert.Equal(t, []string{"s1", "s2", "m1", "m2"}, fits)
	assert.Equal(t, api.CandidateRoleFitHeldSimilar, places["m1"].Held)
}

// "Sales exec" and "HR exec" say a level as "executive" does: heads and
// directors are apart.
func TestShortFormsSayTheirLevel(t *testing.T) {
	for title, want := range map[string]int{
		"Sales Exec": LevelExecutive, "HR Execs": LevelExecutive, "Snr Exec, Sales": LevelSenior, "Asst Mgr, Finance": LevelLead, "Finance Mgr": LevelManager,
		"Sr. BA": LevelSenior, "BA": LevelExecutive, "PM": LevelManager, "HOD, Finance": LevelDirector, "Business Analysts": LevelExecutive,
		"Finance Managers": LevelManager, "Sales Team Leads": LevelLead, "Site Spv": LevelLead,
	} {
		got, ok := TitleLevel(title)
		assert.True(t, ok, title)
		assert.Equal(t, want, got, title)
	}
	fits, apart, _ := orderOf("sales exec", nil, person("head", "Head of Sales"), person("director", "Regional Sales Director"), person("manager", "Sales Manager"),
		person("malay", "Eksekutif Jualan"), person("exec", "Sales Exec"))
	assert.ElementsMatch(t, []string{"malay", "exec"}, fits)
	assert.Len(t, apart, 3)
}

// A sales team's back office is not found for a sales executive, however near
// meaning finds the title: after those who sold before.
func TestASalesTeamsBackOfficeDoesNotSell(t *testing.T) {
	near := map[string]RoleMeaning{"coord": {Score: 0.9, Now: "Sales Coordinator"}, "admin": {Score: 0.9, Now: "Sales Admin"}, "malay": {Score: 0.2}, "rep": {Score: 0.7}, "was": {Score: 0.5}}
	fits, _, places := orderOf("sales executive", near, person("coord", "Sales Coordinator"), person("admin", "Sales Admin"),
		person("malay", "Eksekutif Jualan"), person("rep", "Sales Representative"), person("was", "Barista", HeldTitle{Title: "Sales Executive", EndYear: 2025}))
	assert.Equal(t, []string{"malay", "rep", "was"}, fits[:3])
	assert.Equal(t, api.CandidateRoleFitHeldMentioned, places["coord"].Held)
}

// Two jobs asked for at once: neither's holders are apart for the other's
// level, both are among the first, and those far from both are apart.
func TestTwoJobsAskedForAtOnce(t *testing.T) {
	people := []RolePerson{
		person("ba1", "Business Analyst"), person("ba2", "Senior Business Analyst"), person("ba3", "BA"),
		person("pm1", "Project Manager"), person("pm2", "IT Project Manager"),
		person("ceo", "Chief Executive Officer"), person("vp", "Vice President, Business Analysis"), person("mentions", "Office Administrator"),
	}
	fits, apart, places := orderOf("business analyst or project manager", nil, people...)
	assert.Equal(t, []string{"ba1", "pm1", "ba3", "pm2", "ba2", "mentions"}, fits, "the best of each in turn")
	assert.ElementsMatch(t, []string{"ceo", "vp"}, apart)
	for _, id := range fits[:5] {
		assert.Equal(t, api.CandidateRoleFitHeldNow, places[id].Held, id)
		assert.Empty(t, places[id].Mismatch, id)
	}
	near := map[string]RoleMeaning{"ba1": {Score: 0.9}, "ba2": {Score: 0.9}, "ba3": {Score: 0.8}, "pm1": {Score: 0.85, Job: 1}, "pm2": {Score: 0.8, Job: 1}}
	fits, _, _ = orderOf("business analyst or project manager", near, people...)
	assert.Equal(t, []string{"ba1", "pm1", "ba3", "pm2", "ba2"}, fits[:5])

	// "Accountants and finance managers".
	fits, apart, _ = orderOf("accountant or finance manager", nil, person("acc", "Accountant"), person("fm", "Finance Manager"), person("hr", "HR Executive"))
	assert.Equal(t, []string{"acc", "fm"}, fits)
	assert.Equal(t, []string{"hr"}, apart)

	// One job alone keeps its order.
	fits, apart, _ = orderOf("business analyst", nil, people...)
	assert.Equal(t, "ba1", fits[0])
	assert.ElementsMatch(t, []string{"pm1", "pm2", "ceo", "vp"}, apart)
}

// The role in Malay or in its own words comes before others at the job, even
// when the meaning model does not know the title.
func TestTheRoleInItsOwnWordsComesFirst(t *testing.T) {
	near := map[string]RoleMeaning{"malay": {Score: 0.25}, "senior": {Score: 0.7}, "rep": {Score: 0.65}}
	fits, _, _ := orderOf("sales executive", near, person("rep", "Sales Representative"), person("senior", "Senior Sales Executive"), person("malay", "Eksekutif Jualan"))
	assert.Equal(t, "malay", fits[0])
}

// Asked for a senior one, those a level below come after, however fresh
// their profile and near meaning finds them; "staff" says a level too.
func TestTheLevelAskedForComesBeforeTheOneBelow(t *testing.T) {
	old := person("sr", "Sr. BA")
	old.UpdatedAt = roleDay.AddDate(-4, 0, 0)
	near := map[string]RoleMeaning{"sr": {Score: 0.6}, "ba": {Score: 0.95}}
	fits, _, _ := orderOf("senior business analyst", near, person("ba", "Business Analyst"), old)
	assert.Equal(t, []string{"sr", "ba"}, fits)
	fits, _, _ = orderOf("finance manager", near, person("ba", "Assistant Manager, Finance"), person("sr", "Finance Manager"))
	assert.Equal(t, []string{"sr", "ba"}, fits)

	_, apart, _ := orderOf("staff nurse", nil, person("coo", "Chief Operating Officer"), person("director", "Director of Nursing"), person("nurse", "Staff Nurse"))
	assert.Equal(t, []string{"director", "coo"}, apart)
}
