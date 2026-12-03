package contacts

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

func TestMissingMandatoryContactFields(t *testing.T) {
	email, empty := "siti@example.com", ""
	mandatory := []string{"email", "mobile", "lastName"}

	got := MissingMandatory(mandatory, nil, Details{FirstName: "Siti", Email: &email})
	assert.Equal(t, []string{"mobile", "lastName"}, mandatoryNames(got), "a new contact needs every one")

	old := Details{FirstName: "Siti", Email: &email}
	assert.Empty(t, MissingMandatory(mandatory, &old, Details{FirstName: "Siti", Email: &email, Title: &email}), "an older contact can be edited")
	assert.Equal(t, []string{"email"}, mandatoryNames(MissingMandatory(mandatory, &old, Details{FirstName: "Siti", Email: &empty})), "but not emptied")
}

func mandatoryNames(errs apperr.FieldErrors) []string {
	out := make([]string, 0, len(errs))
	for _, e := range errs {
		out = append(out, e.Field)
	}
	return out
}
