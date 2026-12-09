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
