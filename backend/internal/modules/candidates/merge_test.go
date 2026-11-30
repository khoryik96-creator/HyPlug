package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// A merge fills the kept candidate's empty email and phone, then their
// alternates, with the duplicate's, never taking one they already have.
func TestAMergeFillsTheEmailsAndPhonesOnce(t *testing.T) {
	for _, c := range []struct {
		name            string
		keep, dup       Profile
		phone, altPhone *string
		email, altEmail *string
		filled          []string
	}{
		{name: "their number is our alternate: kept only there",
			keep: Profile{AltPhone: s("+60198887777")}, dup: Profile{Phone: s("+60198887777")},
			altPhone: s("+60198887777")},
		{name: "their other number fills the empty first",
			keep: Profile{AltPhone: s("+60198887777")}, dup: Profile{Phone: s("+60123456789"), AltPhone: s("+60198887777")},
			phone: s("+60123456789"), altPhone: s("+60198887777"), filled: []string{"phone"}},
		{name: "their alternate is our number: not copied",
			keep: Profile{Phone: s("+60123456789")}, dup: Profile{AltPhone: s("+60123456789")},
			phone: s("+60123456789")},
		{name: "a different email becomes the alternate",
			keep: Profile{Email: s("siti@work.example")}, dup: Profile{Email: s("siti@home.example"), AltEmail: s("siti@old.example")},
			email: s("siti@work.example"), altEmail: s("siti@home.example"), filled: []string{"altEmail"}},
		{name: "none of ours: their email and alternate both come over",
			dup:   Profile{Email: s("siti@home.example"), AltEmail: s("siti@old.example")},
			email: s("siti@home.example"), altEmail: s("siti@old.example"), filled: []string{"email", "altEmail"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			got, filled := FillFrom(c.keep, c.dup)
			assert.Equal(t, c.phone, got.Phone)
			assert.Equal(t, c.altPhone, got.AltPhone)
			assert.Equal(t, c.email, got.Email)
			assert.Equal(t, c.altEmail, got.AltEmail)
			assert.Equal(t, c.filled, filled)
		})
	}
}
