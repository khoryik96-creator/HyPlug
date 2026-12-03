package companies

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/classification"
)

func TestMissingMandatoryCompanyFields(t *testing.T) {
	site, city := "baru.example", "Shah Alam"
	mandatory := []string{"website", "city", "industry"}

	got := MissingMandatory(mandatory, nil, Details{Name: "Baru", Website: &site})
	assert.Equal(t, []string{"city", "industry"}, mandatoryNames(got), "a new company needs every one")
	picked := Details{Name: "Baru", Website: &site, City: &city, IndustrySelections: &classification.Selections{Ids: []string{"ind_1"}}}
	assert.Empty(t, MissingMandatory(mandatory, nil, picked), "industries picked from the list count")

	old := Details{Name: "Lama", City: &city}
	assert.Empty(t, MissingMandatory(mandatory, &old, Details{Name: "Lama Trading", City: &city}), "an older company can be edited")
	assert.Equal(t, []string{"city"}, mandatoryNames(MissingMandatory(mandatory, &old, Details{Name: "Lama"})), "but not emptied")
}

func mandatoryNames(errs apperr.FieldErrors) []string {
	out := make([]string, 0, len(errs))
	for _, e := range errs {
		out = append(out, e.Field)
	}
	return out
}
