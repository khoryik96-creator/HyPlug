package assistant

import (
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	danaLim   = "cand_01jbz6w0m0k8q9x2r3s4t5v6w1"
	siti      = "cand_01jbz6w0m0k8q9x2r3s4t5v6w2"
	contohWei = "cand_01jbz6w0m0k8q9x2r3s4t5v6w3"
	meiTan    = "cont_01jbz6w0m0k8q9x2r3s4t5v6w4"
	weiGoh    = "cont_01jbz6w0m0k8q9x2r3s4t5v6w5"
	grace     = "cont_01jbz6w0m0k8q9x2r3s4t5v6w6"
)

// namesakes are people beside clients that hold their names, as Malaysian
// firms often do.
func namesakes() catchUpText {
	return deskText(Desk{
		Names:   map[string]string{danaLim: "Dana Lim", siti: "Siti Aisyah", contohWei: "Tan Cahaya Wei", meiTan: "Mei Tan", weiGoh: "Wei Goh", grace: "Grace Goh"},
		Clients: []string{"Tan Contoh Motor Sdn Bhd", "Goh & Lim Contoh Berhad", "Siti Aisyah Catering", "Dana Lim Consulting", "Tan Cahaya Foods", "Dana Rimbun", "Goh Wei Bakery"},
	}, Labels{danaLim, siti, contohWei, meiTan, weiGoh, grace})
}

// "Tan Contoh Motor" came out as "Mei Tan Contoh Motor" once a Mei Tan was in
// the chat: a client's name stays as it is written, a person's never does.
func TestAClientsNameStaysWholeBesideAPersonOfThatName(t *testing.T) {
	text := namesakes()
	for typed, want := range map[string]string{
		"what is the rate with tan contoh motor and goh & lim contoh?": "what is the rate with tan contoh motor and goh & lim contoh?",
		"rate with Tan Contoh Motor Sdn. Bhd.":                         "rate with Tan Contoh Motor Sdn. Bhd.",
		"tan contoh motors rate, and goh dan lim contoh's":             "tan contoh motors rate, and goh dan lim contoh's",
		"benefits of tan contoh?":                                      "benefits of tan contoh?", // the beginning of its name
		"who is mei tan at tan contoh motor":                           "who is Contact 4 at tan contoh motor",
		"tell me about siti aisyah catering and siti aisyah":           "tell me about siti aisyah catering and Candidate 2",
		"does dana lim consulting know dana lim?":                      "does dana lim consulting know Candidate 1?",
		"did dana lim, consulting manager, reply":                      "did Candidate 1, consulting manager, reply",
		"is tan cahaya wei on any job? tan cahaya foods is hiring":     "is Candidate 3 on any job? tan cahaya foods is hiring",
		"what is the rate with tan?":                                   "what is the rate with someone?", // one word alone is a person's
		"i met lim. contoh is where she works":                         "i met Candidate 1. contoh is where she works",
		"dana rimbuns rate, lim dana's pay and goh wei's":              "dana rimbuns rate, Candidate 1's pay and a contact someone's", // not the bakery: "Goh Wei" may be Wei Goh, surname first
	} {
		assert.Equal(t, want, text.names(typed), typed)
	}
	for wrote, want := range map[string]string{
		"Met Mei Tan of Tan Contoh Motor about Dana Lim and Siti.": "Met Contact 4 of Tan Contoh Motor about Candidate 1 and Candidate 2.",
		"Goh & Lim Contoh wants Lim to start":                      "Goh & Lim Contoh wants Candidate 1 to start",
		"Dana Lim Consulting pays 25%, Dana Lim gets RM 8,500":     "Dana Lim Consulting pays 25%, Candidate 1 gets RM 8,500",
		"Write to hr@tancontohmotor.test or ring +60 12-345 6789":  "Write to [email removed] or ring [phone removed]",
	} {
		assert.Equal(t, want, text.withAmounts(wrote, 500), wrote)
	}
	assert.Equal(t, "Goh & Lim Contoh pays Candidate 1 [amount removed] from 2026-12-01", text.row("Goh & Lim Contoh pays Dana Lim RM 8,500 from 2026-12-01", 500))

	// Without the client known, the words are the people's: privacy first.
	text.companies = nil
	assert.Equal(t, "what is the rate with someone contoh motor?", text.names("what is the rate with tan contoh motor?"))
}

// A candidate's employer is no client: only someone's whole name comes out.
func TestAnEmployerKeepsItsNameButForAPersonsWholeName(t *testing.T) {
	text := namesakes()
	for name, want := range map[string]string{
		"Lim Consulting": "Lim Consulting", "Tan Contoh Motor": "Tan Contoh Motor", "Dana  Lim Consulting": "Candidate 1 Consulting", "Firm of Mei Tan & Co": "Firm of Contact 4 & Co",
	} {
		shown, whole := text.firm(name)
		assert.Equal(t, want, shown)
		assert.Equal(t, want == name, whole, name)
	}
}

// A name word that more than one of them has is written for whoever has it.
func TestASharedNameWordSaysWhoeverHasIt(t *testing.T) {
	text := namesakes()
	assert.Equal(t, "Ask a contact, someone or Candidate 1", text.withAmounts("Ask Goh, Tan or Lim", 100))
	both := deskText(Desk{Names: map[string]string{danaLim: "Dana Lim", siti: "Siti Lim"}}, Labels{danaLim, siti})
	assert.Equal(t, "Ask a candidate", both.withAmounts("Ask Lim", 100))
	same := deskText(Desk{Names: map[string]string{danaLim: "Lim Lim"}}, Labels{danaLim})
	assert.Equal(t, "Ask Candidate 1", same.withAmounts("Ask Lim", 100), "twice in one name is one person")
	same = deskText(Desk{Names: map[string]string{danaLim: "ALI bin Ali"}}, Labels{danaLim})
	assert.Equal(t, "Ask Candidate 1", same.withAmounts("Ask Ali", 100), "in whatever letters")
}

// "placements since 2026-12-01" lost its day: eight digits with dashes look
// like a phone number.
func TestATypedDayIsNoPhoneNumber(t *testing.T) {
	text := namesakes()
	for typed, want := range map[string]string{
		"placements since 2026-12-01 until 2026-12-31": "placements since 2026-12-01 until 2026-12-31",
		"interviews on 31.12.2026, or 1-12-2026.":      "interviews on 31.12.2026, or 1-12-2026.",
		"on 2026-12-01 2026-12-02 ring 012-345 6789":   "on 2026-12-01 2026-12-02 ring [phone removed]",
		"born 01-12-1990, id 901201-10-5566":           "born 01-12-1990, id [phone removed]",
		"(2026-12-01)":                                 "(2026-12-01)",
		"mail hr-2026-12-01@contoh.test":               "mail [email removed]",
		"mail hr.2026-12-01@contoh.test":               "mail [email removed]",
		"see https://contoh.test/2026-12-01/b":         "see [link removed]",
		"ring 1-2026-12-01":                            "ring [phone removed]",
		"ring 2026-12-012":                             "ring [phone removed]",
	} {
		assert.Equal(t, want, text.names(typed), typed)
		assert.Equal(t, want, *CleanChat(&typed, PageIdentity(nil)), typed)
	}
}

// Every text a long chat reads was searched for each of its hundreds of
// people: now only for those with a word of their name in it.
func TestOnlyThoseATextMayNameAreLookedForInIt(t *testing.T) {
	names := map[string]string{danaLim: "Dana Lim"}
	labels := Labels{danaLim}
	for i := range labelsMax - 1 {
		id := fmt.Sprintf("cand_01jbz6w0m0k8q9x2r3s4t6%04d", i)
		names[id], labels = fmt.Sprintf("Person%03d Surname%03d", i, i), append(labels, id)
	}
	text := deskText(Desk{Names: names}, labels)
	require.Len(t, text.people, labelsMax)
	here := text.mentioned("Met DANA lim and surname007 today")
	require.Len(t, here, 2)
	assert.Equal(t, "Candidate 1", here[0].label)
	assert.Empty(t, here[1].id.Full, "their whole name is not in it")
	assert.Equal(t, "Met Candidate 1 and Candidate 9 today", text.names("Met DANA lim and surname007 today"))
	assert.Empty(t, text.mentioned("Nobody is named here"))
}

// A label is written once for a name said surname first, and never cut out of
// a longer one.
func TestALabelThatFollowsItselfIsWrittenOnce(t *testing.T) {
	assert.Equal(t, "Candidate 1 and Candidate 1 Candidate 12", once("Candidate 1 Candidate 1  Candidate 1 and Candidate 1 Candidate 12", "Candidate 1"))
}

// A sign that has more than one small form is found as the pattern finds it.
func TestNamesAreFoundInAnyFormOfTheirLetters(t *testing.T) {
	text := deskText(Desk{Names: map[string]string{danaLim: "Σοφία Kαρας", siti: "Nurul Aşkin"}}, Labels{danaLim, siti})
	assert.Equal(t, "Candidate 1 and Candidate 2", text.names("ΣΟΦΊΑ KΑΡΑΣ and nurul aşkin"))
}

func TestWholeNamesWrittenInAText(t *testing.T) {
	assert.Subset(t, WrittenNames("Spoke to Dana Lim about it. Mei Tan's offer (Siti Aisyah), Nurul binti Hassan; ask DANA GOH"),
		[]string{"Dana Lim", "Lim Dana", "Mei Tan", "Siti Aisyah", "Nurul binti Hassan", "DANA GOH"})
	assert.Empty(t, WrittenNames("she wants RM 8,500, notice two months"))
	assert.NotContains(t, WrittenNames("Dana, Lim came"), "Dana Lim", "a comma parts two people")
	assert.NotContains(t, WrittenNames("Met Dana (Lim was late)"), "Dana Lim")
	var many strings.Builder
	for i := range 400 {
		fmt.Fprintf(&many, "Dana%c%c Lim%c%c, ", 'a'+i%26, 'a'+i/26, 'a'+i%26, 'a'+i/26)
	}
	assert.Contains(t, WrittenNames(many.String()+"Arif Rahman"), "Arif Rahman", "however many come before")
}

// HyPlug finds someone also by their name said surname first or without its
// accents, so it is taken out as it stands there, not as it is saved.
func TestANameIsTakenOutTheWayATextHasIt(t *testing.T) {
	desk := func(looked []string, names map[string]string) catchUpText {
		return deskText(Desk{Names: names, As: writtenAs(looked, names)}, Labels{danaLim, siti})
	}
	for written, saved := range map[string]string{
		"Tan May": "May Tan", "HO ANGEL": "Angel Ho", "Yi An Ng": "Ng Yi An", "Nguyen Van An": "Nguyễn Văn An", "Nguyễn Văn An": "Nguyen Van An", "Dang Thi Hoa": "Đặng Thị Hoa",
		"Jurgen Gross": "Jürgen Groß", "Soren Kjaer": "Søren Kjær", "Isik Yilmaz": "Işık Yılmaz", "Thorir Gudmundsson": "Þórir Guðmundsson",
	} {
		note := written + " said no"
		assert.Equal(t, "Candidate 1 said no", desk(WrittenNames(note), map[string]string{danaLim: saved}).withAmounts(note, 100), "saved as %s", saved)
		typed := strings.ToLower("did " + written + " say no?")
		assert.Equal(t, "did Candidate 1 say no?", desk(NameRuns(typed), map[string]string{danaLim: saved}).names(typed), "saved as %s", saved)
	}

	const both = "Tan May came. Nguyen will too."
	assert.Equal(t, "Candidate 2 came. Nguyen will too.", desk(WrittenNames(both), map[string]string{danaLim: "May Tan", siti: "Tan May"}).withAmounts(both, 100), "whoever is saved just so")
	const again = "Nguyen Van An came; ask Nguyen."
	assert.Equal(t, "Candidate 1 came; ask Candidate 1.", desk(WrittenNames(again), map[string]string{danaLim: "Nguyễn Văn An"}).withAmounts(again, 100))
}
