package industries

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// started is the catalogue as an agency starts with it.
func started() []api.Industry {
	var out []api.Industry
	for _, g := range seedGroups() {
		out = append(out, api.Industry{Id: g.ID, Label: g.Label, SourceKey: &g.ID})
		for _, c := range g.Children {
			out = append(out, api.Industry{Id: c.ID, Label: c.Label, SourceKey: &c.ID, ParentId: &g.ID})
		}
	}
	return out
}

func TestEveryLinkedinNameIsOfAnIndustryHyPlugStartsWith(t *testing.T) {
	items := started()
	for _, n := range linkedinNames {
		assert.NotNil(t, semantic(items, n.label), n.label)
	}
}

func TestLinkedinsIndustryNamesTheAgencysOwn(t *testing.T) {
	items := started()
	for words, want := range map[string]string{
		"IT Services and IT Consulting":     "Tech - Sys Integrator/Svc Provider",
		"Information Technology & Services": "Information Technology & Services", // the agency's own label first
		"Software Development":              "Tech – Software/Software House",
		"Banking":                           "FSI – Banking",
		"insurance":                         "FSI - Insurance",
		"Transportation, Logistics, Supply Chain and Storage":   "Distributions & Logistics",
		"Hospitals and Health Care":                             "Life Science/Medical - Hospitals/Nursing",
		"Staffing and Recruiting":                               "Professional Services - Recruitment & Staffing",
		"Food and Beverage Manufacturing":                       "FMCG – Food & Beverage",
		"Semiconductor Manufacturing":                           "Industrial/Manufacturing - Semiconductor",
		"Oil and Gas":                                           "Oil & Gas – Upstream",
		"Appliances, Electrical, and Electronics Manufacturing": "Industrial/Manufacturing - Electronic Components/EMS/CMS",
		"Business Consulting and Services":                      "Professional Services - Consulting",
		"Higher Education":                                      "Education",
		"Retail":                                                "FMCG – Retail",
	} {
		i := Named(items, words)
		require.NotNil(t, i, words)
		assert.Equal(t, want, i.Label, words)
	}
	for _, words := range []string{"", "Other", "Spectator Sports", "Museums, Historical Sites, and Zoos", "Not software development"} {
		assert.Nil(t, Named(items, words), words)
	}
}

func TestAnIndustryNoLongerInUseIsNotNamed(t *testing.T) {
	items := started()
	for k := range items {
		if items[k].Label == "FSI – Banking" {
			items[k].Retired = true
		}
	}
	assert.Nil(t, Named(items, "Banking"))
}
