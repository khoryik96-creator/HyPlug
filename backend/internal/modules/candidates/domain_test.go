package candidates

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func ptr[T any](v T) *T { return &v }

func TestNormalizeProfile(t *testing.T) {
	in := Profile{
		FirstName:      "  Tan   Wei ",
		LastName:       " Ming ",
		Email:          ptr("  Wei.Ming@Example.com "),
		Phone:          ptr("+65 9123 4567"),
		Nationality:    ptr("sg"),
		CurrentTitle:   ptr("   "),
		CurrentCompany: ptr(" Acme  Sdn Bhd "),
	}
	out, errs := NormalizeProfile(in, "MY")
	assert.Empty(t, errs)
	assert.Equal(t, "Tan Wei", out.FirstName)
	assert.Equal(t, "Ming", out.LastName)
	assert.Equal(t, "wei.ming@example.com", *out.Email)
	assert.Equal(t, "+6591234567", *out.Phone, "numbers with a country code keep it")
	assert.Equal(t, "SG", *out.Nationality)
	assert.Nil(t, out.CurrentTitle, "blank text becomes empty (nil), not a space")
	assert.Equal(t, "Acme Sdn Bhd", *out.CurrentCompany)
}

func TestLocalPhoneNumbersUseTheDefaultRegion(t *testing.T) {
	got, ok := NormalizePhone("012-345 6789", "MY")
	assert.True(t, ok)
	assert.Equal(t, "+60123456789", got)

	_, ok = NormalizePhone("12345", "MY")
	assert.False(t, ok)
}

func TestWorkAuthorizationRules(t *testing.T) {
	tests := []struct {
		name  string
		wa    WorkAuthorization
		valid bool
	}{
		{"local citizen", WorkAuthorization{Status: WorkAuthLocal}, true},
		{"needs a visa", WorkAuthorization{Status: WorkAuthRequiresVisa}, true},
		{"expat with RP-T", WorkAuthorization{Status: WorkAuthExpatEligible, Basis: ptr("rp_t")}, true},
		{"expat without a basis", WorkAuthorization{Status: WorkAuthExpatEligible}, false},
		{"local with a basis", WorkAuthorization{Status: WorkAuthLocal, Basis: ptr("permanent_resident")}, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			wa := tc.wa
			_, errs := NormalizeProfile(Profile{FirstName: "A", WorkAuthorization: &wa}, "MY")
			assert.Equal(t, tc.valid, len(errs) == 0, "%v", errs)
		})
	}
}

func TestInvalidInputListsEveryProblem(t *testing.T) {
	_, errs := NormalizeProfile(Profile{FirstName: " ", Email: ptr("not-an-email"), Phone: ptr("123")}, "MY")
	var fields []string
	for _, e := range errs {
		fields = append(fields, e.Field)
	}
	assert.ElementsMatch(t, []string{"firstName", "email", "phone"}, fields)
}

func TestPatchOnlyChangesSentFields(t *testing.T) {
	before := Profile{FirstName: "Ali", Location: ptr("Penang"), Industry: ptr("Oil & Gas")}
	after := ProfilePatch{
		Location: Change[*string]{Set: true, Value: nil},               // clear
		Industry: Change[*string]{Set: true, Value: ptr("Renewables")}, // change
	}.Apply(before)
	assert.Equal(t, "Ali", after.FirstName)
	assert.Nil(t, after.Location)
	assert.Equal(t, "Renewables", *after.Industry)
}

func TestCents(t *testing.T) {
	for in, want := range map[string]int64{"0": 0, "8500": 850000, "8500.5": 850050, "8500.05": 850005, "999999999999.99": 99999999999999} {
		got, ok := Cents(in)
		assert.True(t, ok, in)
		assert.Equal(t, want, got, in)
	}
	for _, bad := range []string{"", ".5", "1.", "1.234", "-1", "+1", "1e3", "abc", "1234567890123"} {
		_, ok := Cents(bad)
		assert.False(t, ok, bad)
	}
}

func TestExpectedSalaryRangeMustNotRunBackwards(t *testing.T) {
	ok := ValidateCompensation(nil, &SalaryRange{Min: "9000", Max: ptr("9000.00"), Currency: "MYR", Period: "month"})
	assert.Empty(t, ok)
	bad := ValidateCompensation(nil, &SalaryRange{Min: "9000", Max: ptr("8999.99"), Currency: "MYR", Period: "month"})
	assert.Len(t, bad, 1)
	assert.Equal(t, "expectedSalary.max", bad[0].Field)
}

func TestProfilesNotFromTheAPIKeepItsLimits(t *testing.T) {
	// A profile read from a CV skips the contract's checks; the same limits apply.
	link := "linkedin.com/in/" + strings.Repeat("a", 280) // 296 characters, 304 once tidied
	skills := make([]string, 101)
	for i := range skills {
		skills[i] = fmt.Sprintf("skill %d", i)
	}
	_, errs := NormalizeProfile(Profile{
		FirstName: strings.Repeat("é", 101), LinkedinURL: &link, CurrentTitle: ptr(strings.Repeat("x", 201)), Skills: skills,
	}, "MY")
	var fields []string
	for _, e := range errs {
		fields = append(fields, e.Field)
	}
	assert.ElementsMatch(t, []string{"firstName", "linkedinUrl", "currentTitle", "skills"}, fields)

	_, errs = NormalizeProfile(Profile{FirstName: strings.Repeat("é", 100), CurrentTitle: ptr(strings.Repeat("x", 200))}, "MY")
	assert.Empty(t, errs, "at the limit is fine; characters are counted, not bytes")
}

// A job's duties keep their lines (one duty each), so a formatted CV shows
// them as bullets; spaces inside a line are still tidied.
func TestHistoryKeepsDutiesOnTheirOwnLines(t *testing.T) {
	title := "Accountant"
	duties := "  Month-end   close \r\n\r\n\r\n- IFRS 16\n\n"
	h, errs := NormalizeHistory(History{Work: []Job{{Title: &title, Description: &duties}}})
	assert.Empty(t, errs)
	assert.Equal(t, "Month-end close\n\n- IFRS 16", *h.Work[0].Description)
	blank := " \n \n"
	h, _ = NormalizeHistory(History{Work: []Job{{Title: &title, Description: &blank}}})
	assert.Nil(t, h.Work[0].Description)
}

func TestTheSalaryFollowsTheLatestCall(t *testing.T) {
	d := func(day int) time.Time { return time.Date(2026, 11, day, 0, 0, 0, 0, time.UTC) }
	latest := d(8)
	assert.True(t, SalaryFollows(d(1), nil), "the first call")
	assert.True(t, SalaryFollows(d(8), &latest), "a second call on the same day")
	assert.True(t, SalaryFollows(d(9), &latest))
	assert.False(t, SalaryFollows(d(7), &latest), "an earlier call logged late")
}

// The name rule of the one duplicate check (1.192.0): the same phone number
// joins someone already here only when the names agree.
func TestSameName(t *testing.T) {
	agree := [][2]string{
		{"Tan Mei Ling", "mei ling TAN"},                    // order and case
		{"Muhammad Farid bin Hassan", "Farid Hassan"},       // bin, and a first part left out
		{"Nurul Huda binti Ismail", "Nurul Huda Ismail"},    // binti
		{"Siti Aminah bt. Ahmad", "Siti Aminah Ahmad"},      // bt.
		{"Ahmad b. Ali", "Ahmad Ali"},                       // b.
		{"Ravi a/l Kumar", "Ravi Kumar"},                    // a/l
		{"Priya A / P Subramaniam", "Priya Subramaniam"},    // a/p, spaced
		{"Arjun s/o Rajan", "Arjun Rajan"},                  // s/o
		{"M. Farid Hassan", "Muhammad Farid Hassan"},        // an initial
		{"Farid H.", "Farid Hassan"},                        // an initial last
		{"Mohd Farid", "Muhammad Farid"},                    // Mohd
		{"Encik Farid Hassan", "Farid Hassan"},              // a title
		{"Dato' Dr. Mei Tan", "Mei Tan"},                    // titles
		{"José Ramos", "Jose Ramos"},                        // accents
		{"Nurulhuda Ismail", "Nurul Huda Ismail"},           // one word or two
		{"Meiling Tan", "Tan Mei Ling"},                     // one word or two, another order
		{"Mei", "Tan Mei Ling"},                             // a chat saved under a first name
		{"Tan Mei Ling (Melissa)", "Melissa Tan"},           // a name in brackets
		{"Jessica Anak Jimbun", "Jessica Jimbun"},           // anak
		{"  farid   hassan ", "FARID HASSAN"},               // spaces
		{"Siti Aminah binti Ahmad", "Siti Aminah bt Ahmad"}, // bin and binti written either way
		{"Nurulhuda binti Ismail", "Nurul Huda bt. Ismail"}, // one word or two, beside binti
		{"M. Farid bin Hassan", "Muhammad Farid b. Hassan"}, // an initial, beside bin
		{"Siti binti Ahmad", "Siti Aminah binti Ahmad"},     // a first name left out
		{"Ravi", "Ravi a/l Kumar"},                          // the given name alone, beside a/l
		{"M. Hassan", "Muhammad Farid bin Hassan"},          // an initial for the given name
		{"Nurulhuda Ismail", "Nurul Huda binti Ismail"},     // one word or two, one side with binti
		{"Nurul Huda Ismail", "Nurulhuda binti Ismail"},     // and the other way
	}
	for _, c := range agree {
		assert.True(t, SameName(c[0], c[1]), "%q and %q", c[0], c[1])
		assert.True(t, SameName(c[1], c[0]), "%q and %q (the other way)", c[1], c[0])
	}
	differ := [][2]string{
		{"Ahmad Faizal", "Ahmad Fauzi"},  // another name
		{"Farid Hassan", "Nurul Huda"},   // nothing alike
		{"Mei Tan", "Ling Tan"},          // the same surname only
		{"Muhammad Ali", "Muhammad Abu"}, // the same common first part only
		{"Siti", "Siti Aminah"},          // a common first part alone
		{"M. F.", "Muhammad Farid"},      // initials alone
		{"", "Farid Hassan"},             // no name
		{"CV from +60 12-345 6789", "Farid Hassan"},
		{"Farid Hassan", "Farida Hassan"}, // a letter more is another person
		// Whose child they are, swapped: a father and his son named after the
		// grandfather, who may share a number.
		{"Ahmad bin Ismail", "Ismail bin Ahmad"},
		{"Ravi a/l Kumar", "Kumar a/l Ravi"},
		{"Ahmad bin Ismail", "Ahmad Ismail bin Yusof"}, // another father
		// Only the father's part agrees, said by one name alone: a father
		// sending his child's CV, or keeping the family's number.
		{"Ismail", "Ahmad bin Ismail"},
		{"Ahmad", "Siti Aminah binti Ahmad"},
		{"Kumar", "Ravi a/l Kumar"},
		{"Encik Ismail", "Ahmad b. Ismail"},
	}
	for _, c := range differ {
		assert.False(t, SameName(c[0], c[1]), "%q and %q", c[0], c[1])
		assert.False(t, SameName(c[1], c[0]), "%q and %q (the other way)", c[1], c[0])
	}
}

// Two with one email address or LinkedIn profile: the address already says
// they may be one, so only a name that is clearly another's says they are not.
func TestAnotherName(t *testing.T) {
	for _, c := range [][2]string{
		{"Ben Lim", "Benjamin Lim"},               // a short form
		{"Alex Tan Wei Jie", "Alexander Tan"},     // and one left out
		{"Siti", "Siti Aminah binti Ahmad"},       // a common first part alone
		{"M. F. Hassan", "Muhammad Farid Hassan"}, // initials
		{"mei tan", "TAN Mei Ling"},               // order and case
		{"", "Mei Tan"}, {"Mei Tan", " . "},       // not known
	} {
		assert.False(t, AnotherName(c[0], c[1]), "%q and %q", c[0], c[1])
		assert.False(t, AnotherName(c[1], c[0]), "%q and %q (the other way)", c[1], c[0])
	}
	for _, c := range [][2]string{
		{"Arif Rahman", "Mei Tan"},           // an office's address
		{"Mei Tan", "Arif Tan"},              // a family's
		{"Farid Hassan", "Farida Hassan"},    // brother and sister
		{"Ismail", "Ahmad bin Ismail"},       // father and son
		{"Aina Rahman", "Nurul Aina Hashim"}, // one name in common
		{"Tan Mei Ling", "Tan Mei Fong"},     // sisters
	} {
		assert.True(t, AnotherName(c[0], c[1]), "%q and %q", c[0], c[1])
		assert.True(t, AnotherName(c[1], c[0]), "%q and %q (the other way)", c[1], c[0])
	}
}
