package matching

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestTitleLevelReadsEnglishAndMalayTitles(t *testing.T) {
	for title, want := range map[string]int{
		"Finance Intern":                     LevelIntern,
		"Pelatih Industri":                   LevelIntern,
		"SAP FICO Business Analyst":          LevelExecutive,
		"Eksekutif Akaun":                    LevelExecutive,
		"Senior Accountant":                  LevelSenior,
		"Eksekutif Kanan Kewangan":           LevelSenior,
		"Team Lead, Payroll":                 LevelLead,
		"Assistant Manager":                  LevelLead,
		"Penolong Pengurus Sumber Manusia":   LevelLead,
		"Finance Manager":                    LevelManager,
		"Pengurus Kewangan":                  LevelManager,
		"Senior Manager, Tax":                LevelSeniorManager,
		"Pengurus Kanan":                     LevelSeniorManager,
		"Group Financial Controller":         LevelSeniorManager,
		"Head of Finance":                    LevelDirector,
		"Finance Director":                   LevelDirector,
		"Pengarah Kewangan":                  LevelDirector,
		"Managing Director":                  LevelTop,
		"Pengarah Urusan":                    LevelTop,
		"Ketua Pegawai Eksekutif":            LevelTop,
		"VP, Engineering":                    LevelTop,
		"Chief Financial Officer (CFO)":      LevelTop,
		"Personal Assistant to the CEO":      LevelExecutive,
		"Executive Assistant to the MD":      LevelExecutive,
		"Executive Director, Group Strategy": LevelTop,
		"Data Scientist":                     LevelExecutive,
		"Legal Counsel":                      LevelSenior,
		"General Counsel":                    LevelDirector,
	} {
		got, ok := TitleLevel(title)
		assert.True(t, ok, title)
		assert.Equal(t, want, got, title)
	}
	_, ok := TitleLevel("Recruiter")
	assert.False(t, ok, "a title naming only the job says no level")
}

func TestTitleFamilies(t *testing.T) {
	assert.Equal(t, map[string]bool{famIT: true, famFinance: true}, TitleFamilies("SAP FICO Business Analyst"))
	assert.Equal(t, map[string]bool{famGeneral: true}, TitleFamilies("Managing Director"))
	assert.Equal(t, map[string]bool{famIT: true}, TitleFamilies("Software Engineer"), "software engineering is IT")
	assert.Equal(t, map[string]bool{famEngineer: true}, TitleFamilies("Mechanical Engineer"))
	assert.Equal(t, map[string]bool{famSales: true}, TitleFamilies("Account Executive"), "selling, not the books")
	assert.Equal(t, map[string]bool{famFinance: true}, TitleFamilies("Pengurus Kewangan"))
	assert.Empty(t, TitleFamilies("Project Manager"))
	assert.Equal(t, map[string]bool{famGeneral: true}, TitleFamilies("Group President"))
	assert.Equal(t, map[string]bool{famIT: true}, TitleFamilies("Vice President, Business Analysis"), "a vice president is no president")
	assert.Empty(t, TitleFamilies("Vice President"), "nor says of what")
	assert.Empty(t, TitleFamilies("Engineering Manager"), "engineering alone names no function")
	assert.Equal(t, map[string]bool{famEngineer: true}, TitleFamilies("Jurutera Awam"))
}

// Engineer or engineering alone is not another function from software
// engineering: an engineering manager's role fits a software engineering
// manager, and a CTO's a VP of engineering.
func TestEngineeringAloneIsNotAnotherFunctionFromSoftware(t *testing.T) {
	for _, c := range []struct{ job, cand string }{
		{"Engineering Manager", "Software Engineering Manager"},
		{"Senior Engineer", "Senior Software Engineer"},
		{"Chief Technology Officer (CTO)", "VP Engineering"},
		{"Lead Engineer", "Lead Software Engineer"},
	} {
		f, why := Guard(c.job, c.cand)
		assert.InDelta(t, 1, f, 1e-9, "%s for %s: %s", c.cand, c.job, why)
	}
	f, _ := Guard("Engineering Manager", "Senior Software Engineer")
	assert.InDelta(t, levelTwoAway, f, 1e-9, "two levels apart, the same function")
	f, _ = Guard("Senior Software Engineer", "Senior Mechanical Engineer")
	assert.InDelta(t, otherFunction, f, 1e-9, "software and mechanical engineering differ")
}

func TestTheGuardPushesDownAManagingDirectorForAnAnalystRole(t *testing.T) {
	f, why := Guard("SAP FICO Business Analyst", "Managing Director")
	assert.InDelta(t, levelFarAway*otherFunction, f, 1e-9)
	assert.Equal(t, "Far more senior and another job function: Managing Director for a SAP FICO Business Analyst role", why)

	f, why = Guard("SAP FICO Business Analyst", "SAP FICO Consultant")
	assert.InDelta(t, 1, f, 1e-9, "the right level and function")
	assert.Empty(t, why)

	f, _ = Guard("Finance Director", "Managing Director")
	assert.InDelta(t, 1, f, 1e-9, "one level apart, and leading a business fits a director's role")

	f, why = Guard("Finance Manager", "Accounts Intern")
	assert.InDelta(t, levelFarAway, f, 1e-9)
	assert.Equal(t, "Far more junior: Accounts Intern for a Finance Manager role", why)

	f, why = Guard("Finance Manager", "Senior Accountant")
	assert.InDelta(t, levelTwoAway, f, 1e-9, "two levels: a little lower")
	assert.Equal(t, "More junior: Senior Accountant for a Finance Manager role", why)

	f, why = Guard("HR Executive", "Sales Executive")
	assert.InDelta(t, otherFunction, f, 1e-9)
	assert.Equal(t, "Another job function: Sales Executive for a HR Executive role", why)

	f, _ = Guard("Finance Manager", "Bookkeeper")
	assert.InDelta(t, 1, f, 1e-9, "no level said: as it is")
	f, _ = Guard("Finance Manager", "")
	assert.InDelta(t, 1, f, 1e-9)
}

// The recruiter's example: a managing director whose CV mentions SAP,
// finance and ERP, found first by meaning and words, must not rank near the
// top for a SAP FICO Business Analyst job.
func TestAManagingDirectorDoesNotRankNearTheTopForASAPFICOAnalystRole(t *testing.T) {
	found := MeaningFound{Matches: []MeaningMatch{
		{CandidateID: "md", Score: 0.78},   // a CV full of SAP, finance and ERP
		{CandidateID: "mei", Score: 0.74},  // SAP FICO analyst
		{CandidateID: "fico", Score: 0.66}, // SAP FICO consultant
		{CandidateID: "acct", Score: 0.55}, // accountant on SAP
	}, NotMatched: map[string]bool{}}
	words := []CVHit{{CandidateID: "md", Rank: 0.9}, {CandidateID: "mei", Rank: 0.8}, {CandidateID: "erp", Rank: 0.5}}
	titles := map[string]string{
		"md": "Managing Director", "mei": "SAP FICO Analyst", "fico": "SAP FICO Consultant", "acct": "Accountant", "erp": "ERP Executive",
	}
	now := time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC)
	got := rankSuggestions(found, words, nil, now, guardsFor("SAP FICO Business Analyst", titles))
	assert.Equal(t, "mei", got[0])
	assert.Greater(t, indexOf(got, "md"), indexOf(got, "acct"), "below everyone at the job's level: %v", got)
	assert.Equal(t, len(got)-1, indexOf(got, "md"), "last: %v", got)

	// The same CVs for a Finance Director: the managing director stays near the top.
	got = rankSuggestions(found, words, nil, now, guardsFor("Finance Director", titles))
	assert.Equal(t, "md", got[0])
}

func indexOf(ids []string, id string) int {
	for i, x := range ids {
		if x == id {
			return i
		}
	}
	return -1
}

// Where someone sits says nothing of their level: "Business Analyst, CEO's
// Office" is an analyst (1.254.8).
func TestWhoseOfficeSaysNoLevel(t *testing.T) {
	for title, want := range map[string]int{
		"Business Analyst, CEO's Office":              LevelExecutive,
		"Business Analyst, Office of the CEO":         LevelExecutive,
		"Executive Assistant to the Group CEO":        LevelExecutive,
		"Assistant to the Regional Managing Director": LevelExecutive,
		"Chief Executive Officer":                     LevelTop,
	} {
		got, _ := TitleLevel(title)
		assert.Equal(t, want, got, title)
	}
}
