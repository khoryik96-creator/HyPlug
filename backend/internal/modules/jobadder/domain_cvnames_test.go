package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Made-up names only.
func TestTheCVsNameIsSortedAgainstJobAddersAsPeopleWriteNames(t *testing.T) {
	for _, c := range []struct {
		ja, cv       string
		kind, reason string // "" kind: left as JobAdder has it
	}{
		// JobAdder's is empty or junk: the CV's is used.
		{"", "Aina Rahman", KindFix, ReasonEmpty},
		{"   ", "Aina Rahman", KindFix, ReasonEmpty},
		{"Resume Final", "Aina Rahman", KindFix, ReasonJunk},
		{"CV_updated_2023", "Lim Wei Jie", KindFix, ReasonJunk},
		{"Aina Rahman CV.pdf", "Aina Rahman", KindFix, ReasonJunk},
		{"JobAdder candidate", "Tan Mei Ling", KindFix, ReasonJunk},
		{"aina.rahman@example.test", "Aina Rahman", KindFix, ReasonJunk},
		{"Ahmad Faiz Resume", "Ahmad Faiz bin Ismail", KindFix, ReasonJunk},
		{"Resume", "Siti Nurhaliza binti Ahmad", KindFix, ReasonJunk},

		// The CV's is a fuller version of JobAdder's.
		{"Tan Mei", "Michelle Tan Mei Ling", KindFix, ReasonFuller},
		{"Aina", "Aina Rahman", KindFix, ReasonFuller},
		{"Siti", "Siti Nurhaliza binti Ahmad", KindFix, ReasonFuller},
		{"Ahmad Ismail", "Ahmad bin Ismail", KindFix, ReasonFuller},
		{"Nurul Huda", "Nurul Huda binti Kamal", KindFix, ReasonFuller},
		{"Mohd Faiz", "Muhammad Faiz bin Abdullah", KindFix, ReasonFuller},
		{"M. Kumar", "Muthu Kumar", KindFix, ReasonFuller},
		{"Rajesh Kumar", "Rajesh Kumar a/l Subramaniam", KindFix, ReasonFuller},
		{"Kavitha", "Kavitha a/p Ramasamy", KindFix, ReasonFuller},
		{"Rajesh Kumar", "Rajesh Kumar s/o Muthu", KindFix, ReasonFuller},
		{"Ahmad Faiz", "Dato' Ahmad Faiz bin Ali", KindFix, ReasonFuller},
		{"Wong Kar Wai", "Wong Kar Wai (Kelvin)", KindFix, ReasonFuller},

		// Only capitals, spacing, order or punctuation differ.
		{"TAN MEI LING", "Tan Mei Ling", KindFix, ReasonStyle},
		{"tan mei ling", "Tan Mei Ling", KindFix, ReasonStyle},
		{"Tan  Mei   Ling", "Tan Mei Ling", "", ""}, // the same once its spaces are squeezed
		{"Meiling Tan", "Tan Mei Ling", KindFix, ReasonStyle},
		{"Mei Ling Tan", "Tan Mei Ling", KindFix, ReasonStyle},
		{"RAJESH KUMAR A/L SUBRAMANIAM", "Rajesh Kumar a/l Subramaniam", KindFix, ReasonStyle},
		{"Nurul Huda Binti Kamal", "Nurul Huda binti Kamal", KindFix, ReasonStyle},

		// JobAdder's says as much or more: left.
		{"Tan Mei Ling", "Tan Mei Ling", "", ""},
		{"Tan Mei Ling", "TAN MEI LING", "", ""}, // the CV's only in capitals
		{"Michelle Tan Mei Ling", "Tan Mei Ling", "", ""},
		{"Ahmad bin Ismail", "Ahmad Ismail", "", ""},
		{"Rajesh Kumar a/l Subramaniam", "Rajesh Kumar", "", ""},
		{"Dato' Ahmad Faiz", "Ahmad Faiz", "", ""},
		{"Ahmad Faiz", "Dato' Ahmad Faiz", "", ""}, // only a title more: not worth changing a name for
		{"Kavitha Ramasamy", "Dr Kavitha Ramasamy", "", ""},
		{"Puan Siti Aminah", "Siti Aminah", "", ""},
		{"Muthu Kumar", "M. Kumar", "", ""},

		// The names do not match at all: flagged, nothing changes.
		{"Daniel Lim", "Aina Rahman", KindConflict, ReasonMismatch},
		{"Tan Wei Ming", "Tan Mei Ling", KindConflict, ReasonMismatch},
		{"Siti Aminah", "Siti Aishah binti Omar", KindConflict, ReasonMismatch},
		{"Ahmad bin Ismail", "Ismail bin Ahmad", KindConflict, ReasonMismatch}, // a son and his father
		{"Ismail", "Ahmad bin Ismail", KindConflict, ReasonMismatch},           // likely the father: not his given name
		{"Kumar", "Aina Rahman", KindConflict, ReasonMismatch},                 // one word, but none of the CV's
		{"Resume Daniel", "Aina Rahman", KindConflict, ReasonMismatch},

		// The CV's is no name: left.
		{"Aina Rahman", "Curriculum Vitae", "", ""},
		{"", "Resume", "", ""},
		{"Aina Rahman", "aina@example.test", "", ""},
		{"Aina Rahman", "", "", ""},
		{"Aina Rahman", "Page 1 of 2", "", ""},
	} {
		kind, reason, ok := SortName(c.ja, c.cv)
		if c.kind == "" {
			assert.False(t, ok, "%q against JobAdder's %q is left, not %s/%s", c.cv, c.ja, kind, reason)
			continue
		}
		assert.True(t, ok, "%q against JobAdder's %q", c.cv, c.ja)
		assert.Equal(t, c.kind+"/"+c.reason, kind+"/"+reason, "%q against JobAdder's %q", c.cv, c.ja)
	}
}

func TestACVsNameIsKeptWithoutACourtesyTitle(t *testing.T) {
	assert.Equal(t, "Siti Aminah binti Omar", CleanCVName("Puan  Siti Aminah binti Omar"))
	assert.Equal(t, "Lim Wei Jie", CleanCVName("Mr. Lim Wei Jie"))
	assert.Equal(t, "Dato' Ahmad Faiz", CleanCVName("Encik Dato' Ahmad Faiz"))
	assert.Equal(t, "Dr Kavitha a/p Ramasamy", CleanCVName("Dr Kavitha a/p Ramasamy"), "an honour is part of how they are named")
	assert.Equal(t, "Enrique Tan", CleanCVName("Enrique Tan"), "En is a title only as a word of its own")
	assert.Equal(t, "Puan", CleanCVName("Puan"))
}
