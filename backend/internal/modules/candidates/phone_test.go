package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestANumberTypedWithoutItsPlusIsReadWithIt(t *testing.T) {
	for typed, want := range map[string]string{
		"919860470944":   "+919860470944", // India's, typed in Malaysia without its +
		"60 12-345 6789": "+60123456789",
		"012-345 6789":   "+60123456789", // a local number stays the agency country's
		"+6591234567":    "+6591234567",
		"(+016)4282034":  "+60164282034", // a local number with a "+" put on it (a CV's "H/P: (+016)4282034")
		"+016)4282034":   "+60164282034", // as the CV reader quotes it
		"+012-345 6789":  "+60123456789",
	} {
		got, ok := NormalizePhone(typed, "MY")
		assert.True(t, ok, typed)
		assert.Equal(t, want, got, typed)
	}
	for _, typed := range []string{"12345", "0919860470944x", "abc", "15012345678", "9860470944", "+0", "+01"} { // a Chinese mobile typed locally is not American; 10 digits are no whole international number
		_, ok := NormalizePhone(typed, "MY")
		assert.False(t, ok, typed)
	}
}

func TestACVsNumberIsReadInTheCountryItPutsThePersonIn(t *testing.T) {
	in, my := "IN", "MY"
	local := "9860470944"
	assert.Equal(t, "+919860470944", *cvPhone(Profile{Phone: &local, ResidenceCountry: &in}), "Pune, India | 9860470944")
	assert.Equal(t, local, *cvPhone(Profile{Phone: &local}), "no country: as written (the agency's rules then decide)")
	malaysian := "012-345 6789"
	assert.Equal(t, "+60123456789", *cvPhone(Profile{Phone: &malaysian, ResidenceCountry: &my}))
	assert.Equal(t, malaysian, *cvPhone(Profile{Phone: &malaysian, ResidenceCountry: &in}), "no Indian number: left for the agency's rules")
	assert.Nil(t, cvPhone(Profile{ResidenceCountry: &in}))
}
