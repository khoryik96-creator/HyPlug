package leads_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

const factsCV = `Nur Aisyah binti Ahmad
aisyah.ahmad@example.com | +60 12-345 6789 | linkedin.com/in/aisyah
Senior Accountant

PROFILE
Chartered accountant with 9 years of experience in month-end closing and audits.
Expected salary RM 12,000.

WORK EXPERIENCE
Maju Logistik Sdn Bhd
Senior Accountant
2019 - Present
Accounts Executive
Axiata Group Berhad

SKILLS
MFRS, SAP FICO; Excel • Power BI
Month-end closing

EDUCATION
Universiti Malaya`

func TestReadCVFactsTellsTheAIOnlyTitlesSkillsAndYears(t *testing.T) {
	f := leads.ReadCVFacts(factsCV, "")
	assert.Equal(t, []string{"Finance Executive", "Senior Accountant", "Accounts Executive"}, f.Titles, "the role Lead finder reads, then the titles held")
	assert.Equal(t, []string{"MFRS", "SAP FICO", "Excel", "Power BI", "Month-end closing"}, f.Skills)
	require.NotNil(t, f.Years)
	assert.Equal(t, 9, *f.Years)
	assert.Equal(t, "senior", f.Seniority)
	all := strings.Join(append(append([]string{}, f.Titles...), f.Skills...), " ")
	for _, never := range []string{"Aisyah", "example.com", "6789", "linkedin", "Maju", "Axiata", "Universiti", "12,000", "RM"} {
		assert.NotContains(t, all, never)
	}
}

func TestReadCVFactsPutsTheRoleAskedForFirst(t *testing.T) {
	f := leads.ReadCVFacts(factsCV, "Finance Manager")
	require.NotEmpty(t, f.Titles)
	assert.Equal(t, "Finance Manager", f.Titles[0])
	assert.Equal(t, "lead / manager", f.Seniority)
}

// A CV with its skills on one line ("Skills: a, b") or none at all: the
// job's payload still holds lists (null was refused: the AI was never asked).
func TestReadCVFactsReadsSkillsOnOneLineAndNeverGivesNull(t *testing.T) {
	f := leads.ReadCVFacts("HR Business Partner\nSkills: employee relations, workforce planning; Workday\nEducation: Universiti Utara Malaysia", "")
	assert.Equal(t, []string{"employee relations", "workforce planning", "Workday"}, f.Skills)
	none := leads.ReadCVFacts("Seorang pekerja yang rajin.", "")
	assert.NotNil(t, none.Skills)
	assert.NotNil(t, none.Titles)
	assert.Empty(t, none.Skills)
}

// Review of 1.159.0: a name heading the CV beside its title ("Siti Aminah |
// Senior Accountant") and employers after a title ("Finance Manager,
// Maybank", "… at Grab Malaysia") went to the AI. Only the titles go now.
func TestReadCVFactsLeavesTheNameAndEmployersOut(t *testing.T) {
	cv := "Siti Aminah | Senior Accountant\nsiti@example.com +60 12 345 6789\n\nEXPERIENCE\nFinance Manager, Maybank\n" +
		"Senior Accountant at Grab Malaysia\nAudit Associate - Kenanga Investment\n2018 - 2022\nChristopher Lee\n\nSkills\nSAP, Excel\n"
	f := leads.ReadCVFacts(cv, "", "Siti Aminah binti Yusof")
	assert.Contains(t, f.Titles, "Senior Accountant")
	assert.Contains(t, f.Titles, "Finance Manager")
	assert.Contains(t, f.Titles, "Audit Associate")
	all := strings.Join(f.Titles, " | ")
	for _, never := range []string{"Siti", "Aminah", "Yusof", "Maybank", "Grab", "Kenanga", "Christopher", "@", ","} {
		assert.NotContains(t, all, never)
	}
	// The candidate's name is left out wherever it is in the CV.
	f = leads.ReadCVFacts("CURRICULUM VITAE\nExperience\nHR Executive\nAhmad Hr Lead\n", "", "Ahmad Faizal")
	assert.NotContains(t, strings.Join(f.Titles, " | "), "Ahmad")
	assert.Contains(t, f.Titles, "HR Executive")
}
