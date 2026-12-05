package contacts

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestHRGuessName(t *testing.T) {
	for in, want := range map[string][2]string{
		"Farah Aziz":                       {"Farah", "Aziz"},
		"Farah Aziz, CHRP":                 {"Farah", "Aziz"},
		"Farah Aziz (She/Her)":             {"Farah", "Aziz"},
		"Farah Aziz CHRP SHRM-CP":          {"Farah", "Aziz"},
		"Dr. Lim Wei Ling":                 {"Lim Wei", "Ling"},
		"Dato' Sri Kumar Selvam":           {"Kumar", "Selvam"},
		"Sri Devi Nair":                    {"Sri Devi", "Nair"},
		"Tan Sri Ahmad Zaki":               {"Ahmad", "Zaki"},
		"Tan Mei Ling":                     {"Tan Mei", "Ling"},
		"Nur Aisyah binti Ahmad":           {"Nur Aisyah", "Ahmad"},
		"Muhammad Hafiz bin Abdul Rahman":  {"Muhammad Hafiz", "Abdul Rahman"},
		"Kavitha a/p Subramaniam":          {"Kavitha", "Subramaniam"},
		"Madonna":                          {"Madonna", ""},
		"FARAH AZIZ BINTI AHMAD":           {"FARAH AZIZ", "AHMAD"},
		"LIM WEI LING":                     {"LIM WEI", "LING"},
		"Daniel Lee | Talent Acquisition":  {"Daniel", "Lee"},
		"Siti Hajar - HR Business Partner": {"Siti", "Hajar"},
		"":                                 {"", ""},
	} {
		first, last := HRGuessName(in)
		assert.Equal(t, want, [2]string{first, last}, "%q", in)
	}
}
