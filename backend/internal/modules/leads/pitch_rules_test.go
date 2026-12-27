package leads

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func TestWhoCanBePitched(t *testing.T) {
	t.Parallel()
	assert.Equal(t, api.LeadPitchStateOk, PitchStateOf(Standing{}, false))
	assert.Equal(t, api.LeadPitchStateWorksThere, PitchStateOf(Standing{WorksThere: true, Placed: true}, false))
	assert.Equal(t, api.LeadPitchStateOnTheirJob, PitchStateOf(Standing{OnTheirJob: true, NotLooking: true}, false))
	assert.Equal(t, api.LeadPitchStatePlaced, PitchStateOf(Standing{Placed: true}, false))
	assert.Equal(t, api.LeadPitchStateNotLooking, PitchStateOf(Standing{NotLooking: true}, false))
	assert.Equal(t, api.LeadPitchStatePitched, PitchStateOf(Standing{OnTheirJob: true}, true), "once pitched, that is what is said")
}

func TestAnAdForAJobTheAgencyHasAlready(t *testing.T) {
	t.Parallel()
	for _, same := range [][2]string{
		{"Senior Accountant", "senior accountant"}, {"Senior Accountant (Petaling Jaya)", "Senior Accountant"},
		{"[Urgent] Senior Accountant", "Senior Accountant"}, {"Senior Accountant - up to RM8k", "Senior Accountant"},
		{"Accountant, Treasury", "Accountant Treasury"}, {"Accountant", "Accountant | Kuala Lumpur"},
	} {
		assert.True(t, SameJob(same[0], same[1]), "%v", same)
	}
	for _, other := range [][2]string{
		{"Senior Accountant", "Accountant"}, {"Accountant - Tax", "Accountant - Treasury"}, {"", "Accountant"}, {"(KL)", "(KL)"},
		{"Finance Manager", "Finance Executive"},
	} {
		assert.False(t, SameJob(other[0], other[1]), "%v", other)
	}
}

func TestAPitchNeverSaysWhoItIs(t *testing.T) {
	t.Parallel()
	d := PitchDraft("Senior Accountant (RM8k)", "Northwind Trading Sdn. Bhd.", "Petaling Jaya", "You know IFRS and SAP; sapphire is not needed.",
		PitchPerson{Title: "Senior Accountant at Contoh Berhad", Employer: "Contoh Berhad", Place: "Shah Alam",
			Skills: []string{"Payroll", "SAP", "sap", "Contoh ERP", "IFRS", strings.Repeat("a long sentence ", 4)}, Notice: &Notice{Value: 1, Unit: "month"}})
	assert.Equal(t, "Senior Accountant: a candidate who could suit you", d.Subject)
	assert.Equal(t, "Hi,\n\nI saw that Northwind Trading is hiring for its Senior Accountant role (Petaling Jaya). I have someone who could suit it:\n\n"+
		"• Current role: Senior Accountant\n• Strong in: SAP, IFRS\n• Based in Shah Alam\n• Can start after 1 month's notice\n\n"+
		"Shall I set up a call with them? I can send you more about them today.\n\nBest regards,", d.Body)

	d = PitchDraft("Accountant", "Contoh", "", "", PitchPerson{Title: "Maju Foods Accountant", Employer: "Maju Foods (M) Sdn Bhd",
		Skills: []string{"Audit", "Tax", "Payroll", "Costing"}, Notice: &Notice{Value: 0, Unit: "month"}})
	assert.NotContains(t, d.Body, "Maju", "a title with the employer's name is left out")
	assert.Contains(t, d.Body, "Strong in: Audit, Tax, Payroll\n", "with no ad to go by, their first ones")
	assert.Contains(t, d.Body, "Can start immediately")
	assert.Contains(t, d.Body, "for its Accountant role. I have")

	d = PitchDraft("Accountant", "Limited", "", "", PitchPerson{Notice: &Notice{Value: 6, Unit: "week"}})
	assert.Contains(t, d.Body, "I saw that Limited is hiring", "a name that is all legal words stays")
	assert.Contains(t, d.Body, "Can start after 6 weeks' notice")
	assert.Contains(t, PitchDraft("Accountant", "Contoh", "", "", PitchPerson{}).Body, "I have someone who could suit it.\n\nShall")
}

func TestOtherAgenciesAreNotPitchedTo(t *testing.T) {
	t.Parallel()
	for _, name := range []string{"Agensi Pekerjaan Contoh Sdn Bhd", "Contoh Recruitment", "Contoh Staffing Solutions", "Contoh Headhunters"} {
		assert.True(t, IsAgency(name), name)
	}
	for _, name := range []string{"Northwind Trading Sdn Bhd", "Maju Foods Bhd", "Shays Logistics", "Agensi Kelayakan Contoh"} {
		assert.False(t, IsAgency(name), name)
	}
}

// A lead at a company of the same name in HyPlug is theirs, unless LinkedIn
// has them as two companies: a page not known, or by LinkedIn's number on one
// side only, tells nothing.
func TestSamePageTellsTwoCompaniesOfOneNameApart(t *testing.T) {
	page := func(slug string) *string {
		p := "https://www.linkedin.com/company/" + slug + "/"
		return &p
	}
	for _, c := range []struct {
		named *string
		ours  string
		same  bool
	}{
		{nil, "", true},
		{nil, "https://www.linkedin.com/company/apex", true},
		{page("apex"), "", true},
		{page("apex"), "https://my.linkedin.com/company/Apex/about/", true},
		{page("apex"), "https://www.linkedin.com/company/apex-builders", false},
		{page("1234"), "https://www.linkedin.com/company/apex", true},
		{page("1234"), "https://www.linkedin.com/company/1234/", true},
		{page("1234"), "https://www.linkedin.com/company/99", false},
	} {
		assert.Equal(t, c.same, samePage(c.named, c.ours), "%v and %q", c.named, c.ours)
	}
}
