package redact

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestScrubAndFound(t *testing.T) {
	id := IdentityOf("Ahmad bin Ali", "Ahmad.Ali@Mail.com", "+60 12-345 6789")
	assert.Equal(t, Identity{Full: []string{"Ahmad", "bin", "Ali"}, Names: []string{"Ahmad", "Ali"},
		Emails: []string{"ahmad.ali@mail.com"}, Phones: []string{"60123456789"}}, id)

	text := "Ahmad led audits. Email ahmad.ali@mail.com, call 012-345 6789, see linkedin.com/in/ahmad. 2019-2021 at Alibaba."
	assert.ElementsMatch(t, []string{"name", "email", "phone"}, Found(text, id))
	clean := Scrub(text, id)
	assert.Equal(t, "the candidate led audits. Email [email removed], call [phone removed], see [link removed] 2019-2021 at Alibaba.", clean)
	assert.Empty(t, Found(clean, id))
	assert.Empty(t, IdentityOf("", "", "123").Phones, "too short to be a phone")
}

func TestAnAlternateEmailAndPhoneAreTakenOutToo(t *testing.T) {
	id := IdentityOf("Ahmad bin Ali", "ahmad@work.example", "+60 12-345 6789").With(" Ahmad@Home.Example ", "+65 9123 4567").With("", "12")
	assert.Equal(t, []string{"ahmad@work.example", "ahmad@home.example"}, id.Emails)
	assert.Equal(t, []string{"60123456789", "6591234567"}, id.Phones, "too short to be a phone: left out")
	clean := Scrub("Personal: ahmad@home.example, or WhatsApp +65 9123 4567.", id)
	assert.Equal(t, "Personal: [email removed], or WhatsApp [phone removed].", clean)
}

// Word turns a typed " - " into an en dash and keeps some spaces and hyphens
// from breaking; people write a slash, and a number copied from a phone has
// marks around it that do not show. It is the same number.
func TestAKnownPhoneIsFoundHoweverItIsWritten(t *testing.T) {
	id := IdentityOf("Dana Lim", "", "+60 12-345 6789")
	for _, written := range []string{
		"012-345 6789", "0123456789", "+60 (12) 345 6789", "012 – 345 6789", "+6012 – 345 6789", "012–3456789", "012\u2011345\u20116789", "012\u00a0345\u00a06789",
		"012/345 6789", "012/3456789", "012 — 345 6789", "012\u2212345 6789", "012\u202f345\u202f6789", "\u202a+60 12\u2011345 6789\u202c", "012\u00ad345 6789", "012 · 345 · 6789",
	} {
		assert.Equal(t, []string{"phone"}, Found("Call "+written+" any time", id), "%q", written)
		assert.Equal(t, "Call [phone removed] any time", strings.Trim(strings.NewReplacer("\u202a", "", "\u202c", "").Replace(Scrub("Call "+written+" any time", id)), " "), "%q", written)
	}
	dates := "Finance Manager, 03/2019 – 05/2021; 2015 – 2019"
	assert.Empty(t, Found(dates, id))
	assert.Equal(t, dates, Scrub(dates, id), "dates stay")
}

// A single name word that is also a month, a noun, a place, a lineage word
// or a verb is not the person (CV Studio's rules): a blind CV holding it must
// not be refused, nor the text rewritten.
func TestOrdinaryWordsInANameAreNotThePerson(t *testing.T) {
	for _, c := range []struct{ name, text string }{
		{"May Tan Siew Ling", "Account Executive, Jan 2020 - May 2023."},
		{"Arun Jaya", "Based in Petaling Jaya, Selangor."},
		{"Grace Lim", "Handled a 30-day grace period for invoices."},
		{"Muhammad Hafiz bin Abdul Rahman", "Worked with Abdul's team on audits."},
		{"Daniel Do", "Able to do month-end closing."},
		{"Siti Nur binti Rahman", "Reported to Aminah binti Rahman."},
		{"Ruby Wong", "Built apps with Ruby on Rails."},
	} {
		id := IdentityOf(c.name, "", "")
		assert.Empty(t, Found(c.text, id), c.name)
		assert.Equal(t, c.text, Scrub(c.text, id), c.name)
	}
}

func TestTheNameIsFoundWhereItReadsAsThePerson(t *testing.T) {
	for _, c := range []struct{ name, text, scrubbed string }{
		{"May Tan Siew Ling", "MAY TAN SIEW LING\nSenior Auditor", "the candidate\nSenior Auditor"},
		{"May Tan Siew Ling", "Siew Ling led the audit.", "the candidate the candidate led the audit."},
		{"Arun Jaya", "Contact Arun for details.", "Contact the candidate for details."},
		{"Grace Lim", "grace lim, auditor", "the candidate, auditor"},
		{"Vinay Lariya", "Vinay's team; Lariya-led review.", "the candidate's team; the candidate-led review."},
		{"Dr. Vinay Lariya", "Dr. Vinay Lariya", "Dr. the candidate"},
		{"Suharto", "Suharto led delivery.", "the candidate led delivery."},
		{"May", "May led delivery from May 2023.", "the candidate led delivery from May 2023."},
	} {
		id := IdentityOf(c.name, "", "")
		assert.Equal(t, []string{"name"}, Found(c.text, id), c.name)
		assert.Equal(t, c.scrubbed, Scrub(c.text, id), c.name)
	}
}

func TestNamesInScriptsWithoutCapitalsAreFound(t *testing.T) {
	chinese := IdentityOf("陈 伟明", "", "")
	assert.Equal(t, "Contact the candidate for details", Scrub("Contact 伟明 for details", chinese))
	assert.Equal(t, "推荐the candidate担任经理", Scrub("推荐伟明担任经理", chinese), "Chinese has no spaces between words")
	assert.Equal(t, []string{"name"}, Found("由伟明负责", chinese))

	tamil := IdentityOf("Kumar முருகன்", "", "")
	assert.Equal(t, "Referee: the candidate", Scrub("Referee: முருகன்", tamil))
	assert.Equal(t, "முருகன்கள்", Scrub("முருகன்கள்", tamil), "inside a longer Tamil word it is not the name")

	assert.Equal(t, "a grace period", Scrub("a grace period", IdentityOf("Grace Tan", "", "")), "Latin keeps its rule: capitals only")
}

// What a recruiter types in a chat often has names in small letters ("has
// siti replied?"): ScrubTyped takes them out too, but never an everyday word.
func TestATypedNameIsTakenOutInSmallLettersToo(t *testing.T) {
	siti := IdentityOf("Siti Aminah", "", "")
	assert.Equal(t, "has siti replied?", ScrubWith("has siti replied?", siti, "X"), "a CV's rules: only with a capital")
	assert.Equal(t, "has X replied? and X?", ScrubTyped("has siti replied? and aminah?", siti, "X"))
	grace := IdentityOf("Grace Lim", "", "")
	assert.Equal(t, "what grace period does X have?", ScrubTyped("what grace period does lim have?", grace, "X"), "an everyday word is not the person")
	may := IdentityOf("May", "", "")
	assert.Equal(t, "may I ask about X?", ScrubTyped("may I ask about May?", may, "X"))
}

// "whats siti aminahs salary": a whole name typed without the apostrophe is
// the person's too; a first name alone is not ("Ana" is not "Anas").
func TestAWholeNameTypedWithABareSIsThePersons(t *testing.T) {
	siti := IdentityOf("Siti Aminah", "", "")
	assert.Equal(t, "whats X's salary, and X's?", ScrubTyped("whats siti aminahs salary, and Siti Aminah's?", siti, "X"))
	assert.Equal(t, "whats sitis salary", ScrubTyped("whats sitis salary", siti, "X"))
	whole := Identity{Full: siti.Full}
	assert.Equal(t, "X and siti aminahsan", ScrubTyped("siti aminah and siti aminahsan", whole, "X"))
	assert.Equal(t, "Siti Aminahs CV", ScrubWith("Siti Aminahs CV", whole, "X"), "only what is typed in a chat")
}
