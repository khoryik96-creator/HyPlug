package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// The AI's words for a phone or an email become what is saved of that person.
func TestWaysArePutWhereAnAnswerAsksForThem(t *testing.T) {
	const cand, cont, other = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", "cont_01jbz6w0m0k8q9x2r3s4t5v6w8", "cand_01jbz6w0m0k8q9x2r3s4t5v6w9"
	people := Labels{cand, cont, other}
	ways := map[string]Ways{
		cand: {Phones: []string{"+60123456789"}},
		cont: {Phones: []string{"+60187776666 (mobile)", "+60322224444 (office)"}, Emails: []string{"mei.tan@northwind.test"}},
	}
	for answer, want := range map[string]string{
		"Ring [phone of Contact 2].":                                   "Ring +60187776666 (mobile) / +60322224444 (office).",
		"Write to [email of contact 2] or ring [Phone of Candidate 1]": "Write to mei.tan@northwind.test or ring +60123456789",
		"[mobile number of Contact 2]; [e-mail address for Contact 2]": "+60187776666 (mobile) / +60322224444 (office); mei.tan@northwind.test",
		"[email of Candidate 1]":                                       "(no email saved)",
		"[phone of Candidate 3]":                                       "(phone number not shown)", // someone the reader may not see
		"[phone of Candidate 2]":                                       "(phone number not shown)", // number 2 is a contact
		"[email of Contact 9]":                                         "(email not shown)",
		"[phone of Contact 2":                                          "[phone of Contact 2",
		"The phone of Contact 2.":                                      "The phone of Contact 2.",
	} {
		assert.Equal(t, want, withWays(answer, people, ways), answer)
	}
}
