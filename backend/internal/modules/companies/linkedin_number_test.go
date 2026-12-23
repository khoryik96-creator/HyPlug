package companies

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestCheckLinkedinNumber(t *testing.T) {
	const page, numeric = "https://www.linkedin.com/company/northwind-trading/", "https://www.linkedin.com/company/1234567/"
	for name, c := range map[string]struct {
		saved, page, number string
		wrong               []string
	}{
		"the company's page":              {page, page, "1234567", nil},
		"saved another way":               {"my.linkedin.com/company/Northwind-Trading/about/?trk=x", page, "1234567", nil},
		"another page":                    {page, "https://www.linkedin.com/company/bluewater-logistics/", "1234567", []string{"companyUrl"}},
		"a page starting the same":        {page, "https://www.linkedin.com/company/northwind-trading-2/", "1234567", []string{"companyUrl"}},
		"no page saved":                   {"", page, "1234567", []string{"companyUrl"}},
		"both no company page":            {"https://www.linkedin.com/in/dana-lim", "https://www.linkedin.com/in/dana-lim", "1234567", []string{"companyUrl"}},
		"no number":                       {page, page, "12x", []string{"linkedinCompanyId"}},
		"the number in the address":       {numeric, numeric, "1234567", nil},
		"not the number in the address":   {numeric, numeric, "7654321", []string{"linkedinCompanyId"}},
		"another page and a wrong number": {page, numeric, "7654321", []string{"companyUrl", "linkedinCompanyId"}},
	} {
		errs := checkLinkedinNumber(c.saved, c.page, c.number)
		var fields []string
		for _, e := range errs {
			fields = append(fields, e.Field)
		}
		assert.Equal(t, c.wrong, fields, name)
	}
}

func TestAKeptLinkedinNumberIsDueAfter180Days(t *testing.T) {
	now := time.Date(2026, 12, 22, 9, 0, 0, 0, time.UTC)
	assert.False(t, LinkedinNumber{ReadAt: now.AddDate(0, 0, -180)}.Due(now))
	assert.True(t, LinkedinNumber{ReadAt: now.AddDate(0, 0, -181)}.Due(now))
}
